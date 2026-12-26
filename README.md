# Sync

A backend-as-a-service in a box. So far: user accounts and tokens for your apps, a synced copy of each user's [StarlingDB](https://starlingdb.dev) databases, a key for each user to encrypt them with, and a dashboard to manage them.

```bash
bun install
cp .env.example .env   # then set ADMIN_PASSWORD
bun dev                # or `bun start` in production, behind HTTPS
```

`bun test` runs the tests and `bun check` type checks. Data lives in `data/`: accounts in `sync.sqlite`, and each user's databases in `users/<user ID>/<name>.starling`.

`bun run build` compiles Sync and its dashboard into a single executable, `apps/sync/dist/sync`, for the current platform. It reads the same settings from the environment or a `.env` in the directory you run it from, and keeps `data/` there too.

Run everything from the root of the repository, as `.env`, `bunfig.toml` and `data/` are found from there. It's a monorepo of Bun workspaces:

- `apps/sync`: Sync itself, the API and the dashboard
- `apps/demo`: an example todo list that signs its users up and in through Sync, and syncs their todos between devices. With `bun dev` running, start it with `bun dev:demo` and open http://localhost:3001.
- `libs/contract`: the API contract, imported as `@sync/contract`
- `libs/account-key`: the keys made from a user's password, imported as `@sync/account-key`
- `libs/router`: the router both apps use, imported as `@sync/router`. See [its README](libs/router/README.md).

Behind a reverse proxy, set `TRUST_PROXY=true` so rate limits apply to each client rather than to the proxy. If the proxy sends `X-Real-IP` instead of `X-Forwarded-For`, set `TRUST_PROXY=x-real-ip`. Leave it off otherwise, or clients can dodge the limits.

Any website can use the auth and sync APIs by default. To allow only your own, set `ALLOWED_ORIGINS` to a comma-separated list, such as `https://app.example.com,http://localhost:3001`. Browsers enforce this, so it doesn't stop scripts or native apps. The admin API never allows other origins.

## Deploy to Railway

`.railway/railway.ts` declares Sync, the volume that holds its data, and the demo. Pushing doesn't apply it; the [Railway CLI](https://docs.railway.com/infrastructure-as-code) does.

1. Create an empty Railway project just for Sync. Applying **deletes** anything in the project that the file doesn't declare.
2. Run `railway login`, then `railway link`.
3. Run `railway config plan` to preview, then `railway config apply`.
4. Set `ADMIN_PASSWORD` on the `sync` service in Railway. It won't start without one.
5. Generate a domain for `sync` in its networking settings, then one for `demo`.
6. Redeploy `demo`, which finds Sync by its domain and won't start without one.

Anyone who signs up in the demo gets a real account in this Sync. To go without the demo, remove it from the file before applying.

## Auth API

Send and receive JSON, with a `Content-Type: application/json` header on any body. Failures are `{ code, status, message }`, plus oRPC's own `defined` flag: `message` is fit to show, and `code` is for your app to act on, such as `EMAIL_TAKEN`.

`libs/contract` defines every route's path, input, reply and custom error codes as an [oRPC](https://orpc.dev) contract. The server implements it, and the dashboard's and the demo's clients are typed from it.

| Request | Body | Returns |
| --- | --- | --- |
| `POST /api/auth/sign-up` | `{ email, authKey, wrappedKey, recoveryWrappedKey }` | `{ user, wrappedKey, token, expiresAtMs }` |
| `POST /api/auth/sign-in` | `{ email, authKey }` | `{ user, wrappedKey, token, expiresAtMs }` |
| `GET /api/auth/user` | | `{ user }` |
| `POST /api/auth/sign-out` | | nothing; revokes the token |
| `POST /api/auth/change-credentials` | `{ current: { email, authKey }, next: { email, authKey, wrappedKey } }` | `{ user, wrappedKey, token, expiresAtMs }`; revokes every other token |
| `POST /api/auth/delete-account` | `{ email, authKey }` | nothing; deletes the user and their synced data, in every app |

Sign-up allows 20 requests an hour per IP address, and sign-in 20 a minute, which changing credentials and deleting an account count towards. Past that they return 429 with a `Retry-After` header in seconds.

`GET /api/auth/user` and sign-out need `Authorization: Bearer <token>`. To authenticate a request in your own backend, forward its token to `GET /api/auth/user`.

## End-to-end encryption

Sync never sees a password. `@sync/account-key` splits it in the browser into an `authKey`, sent in its place, and a key that stays on the device to unwrap the user's account key. Sign-up and sign-in only accept an `authKey`.

```ts
// Sign up
const { keys, recoveryCode, accountKey } = await createAccountKey({ email, password });
// Have the user save the recoveryCode, then:
await api.auth.signUp({ email, ...keys });

// Sign in
const { authKey, wrappingKey } = await derivePasswordKeys({ email, password });
const { wrappedKey } = await api.auth.signIn({ email, authKey });
const accountKey = await unwrapAccountKey(wrappedKey, wrappingKey);

// Either way, 32 bytes for your app's own use
const fieldKey = await deriveFieldKey(accountKey, "my-app");
```

Your app chooses which fields to encrypt, and encrypts them before it stores them in StarlingDB. **Sync, and the admin in its dashboard, can read every field you don't.** Record IDs, field names, and when things sync are always visible. The demo encrypts each todo's title, in `apps/demo/src/encryption.ts`.

### Changing an email or password

The email is part of how a user's keys are made, so a new email needs new keys as much as a new password does. Either way, ask for the current password:

```ts
const current = await derivePasswordKeys({ email, password });
const { wrappedKey } = await api.auth.signIn({ email, authKey: current.authKey });
const login = { email: newEmail, password: newPassword }; // or the same as before
const keys = await rewrapAccountKey({ wrappedKey, wrappingKey: current.wrappingKey, login });
const { token } = await api.auth.changeCredentials({
  current: { email, authKey: current.authKey },
  next: { email: login.email, ...keys },
});
```

The user keeps their ID, data and recovery code. Their other devices are signed out, and any reset link stops working.

### Forgotten passwords

In the dashboard, **Reset password** makes a link to send to the user. It works once, within an hour. On the page it opens, they set a new password with their recovery code and keep their data. The same code works next time.

Without the code, they can only start over: that deletes their synced data, in every app, and gives them a new user ID. **Nobody can recover data for a user who has lost both their password and their recovery code.**

## Sync API

`POST /api/databases/<name>/sync` syncs one of the signed-in user's StarlingDB databases, with the same `Authorization` header. The first sync creates it. Your app picks the name: up to 64 lowercase letters, digits, `-` and `_`.

```ts
import { sync } from "@starlingdb/core";
import { httpExchange } from "@starlingdb/core/http";

await sync(
  db,
  httpExchange("https://sync.example.com/api/databases/notes/sync", {
    Authorization: `Bearer ${token}`,
  }),
);
```

With `@starlingdb/worker`, pass the same address and header as `sync.url` and `sync.headers`, and set `sync.pollMs`, as there's no live socket yet. Keep the app and Sync on versions of StarlingDB that speak the same sync protocol.

Deleting a user deletes their databases here, but not the copies on their devices.
