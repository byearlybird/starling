# Starling

A backend-as-a-service in a box. So far: user accounts and tokens for your apps, a synced copy of each user's [StarlingDB](https://starlingdb.dev) databases, a key for each user to encrypt them with, and a dashboard to manage them.

```bash
bun install
cp .env.example .env   # then set ADMIN_PASSWORD
bun dev                # or `bun start` in production, behind HTTPS
```

That runs Starling and the demo, a todo list that uses it: open http://localhost:3001 for the app, and http://localhost:3000/admin for the dashboard. `bun dev:starling` and `bun dev:demo` run one alone, and `bun start` runs only Starling.

`bun test` runs the tests and `bun check` type checks. Data lives in `data/`: accounts in `sync.sqlite`, and each user's databases in `users/<user ID>/<name>.starling`. To back it up, stop the server and copy the folder.

Run everything from the root of the repository, as `.env`, `bunfig.toml` and `data/` are found from there. It's a monorepo of Bun workspaces:

- `apps/`, what you run:
  - `apps/starling`: the server that runs Starling on its own, with its settings from the environment
  - `apps/demo`: an example todo list that signs its users up and in through Starling, and syncs their todos between devices
- `packages/`, what other projects install:
  - `packages/starling-server`: Starling itself, the API and the dashboard, as `@byearlybird/starling-server`. Not on npm yet.
  - `packages/starling-client`: an app's side of Starling, published as `@byearlybird/starling-client`. See [its README](packages/starling-client/README.md).
- `libs/`, what only this repository uses. A published package bundles what it needs of them:
  - `libs/contract`: the API contract, in parts for auth, sync and the dashboard, imported as `@starling/contract`
  - `libs/account-key`: the keys made from a user's password, imported as `@starling/account-key`

## Run the Docker image

```bash
docker run -p 3000:80 -v starling:/storage -e ADMIN_PASSWORD='at least 12 characters' ghcr.io/byearlybird/starling:0.5.0
```

It's for x64, and listens on port 80. Mount a volume at `/storage`, or its users are lost with the container. Its settings are the environment variables in `.env.example`. Serve it over HTTPS, as the dashboard's sign-in needs it anywhere but on localhost. It also works with [ONCE](https://github.com/basecamp/once): pass `ADMIN_PASSWORD` to `once deploy` with `--env`.

To release a version, push a tag such as `v0.5.0`.

## Serve it from an app

Starling can also run inside an app's own Bun server. `createStarlingServer` returns routes for `Bun.serve`, the API under `/api` and the dashboard under `/admin`, and the app keeps every other path:

```ts
import { createStarlingServer } from "@byearlybird/starling-server";
import index from "./index.html";

const starling = createStarlingServer({
  adminPassword: "at least 12 characters",
  // The header a reverse proxy names the client in, such as "x-real-ip". Null without a proxy.
  trustProxy: null,
  // The websites whose pages may use the API: "*", or a list of origins.
  allowedOrigins: "*",
  dataDir: "data",
  secureCookie: true,
  dashboardName: "Starling",
});

Bun.serve({ routes: { "/*": index, ...starling.routes } });
```

`apps/starling/src/index.ts` is a whole server. Its `settings.ts` reads these options from `ADMIN_PASSWORD`, `TRUST_PROXY`, `ALLOWED_ORIGINS` and `DASHBOARD_NAME`, which `.env.example` explains. The dashboard is styled with Tailwind, so the app's `bunfig.toml` needs this repository's `[serve.static]` plugin.

## Deploy to Railway

`.railway/railway.ts` declares Starling, from its Docker image, the volume that holds its data, and the demo, from this repository. Pushing doesn't apply it; the [Railway CLI](https://docs.railway.com/infrastructure-as-code) does.

1. Create an empty Railway project just for Starling. Applying **deletes** anything in the project that the file doesn't declare.
2. Run `railway login`, then `railway link`.
3. Run `railway config plan` to preview, then `railway config apply`.
4. Set `ADMIN_PASSWORD` on the `sync` service in Railway. It won't start without one.
5. Generate a domain for `sync` in its networking settings, then one for `demo`.
6. Redeploy `demo`, which finds Starling by its domain and won't start without one.

To update Starling, change the image's version in the file and apply it again.

Anyone who signs up in the demo gets a real account in this Starling.

## Use it from an app

[`@byearlybird/starling-client`](packages/starling-client/README.md) signs users in, syncs their databases and encrypts their fields. It does everything below for you.

## Auth API

Send and receive JSON, with a `Content-Type: application/json` header on any body. Failures are `{ code, status, message }`, plus oRPC's own `defined` flag: `message` is fit to show, and `code` is for your app to act on, such as `EMAIL_TAKEN`.

`libs/contract` defines every route's path, input, reply and custom error codes as an [oRPC](https://orpc.dev) contract. The server implements it, and the dashboard and `@byearlybird/starling-client` are typed from it.

| Request | Body | Returns |
| --- | --- | --- |
| `POST /api/auth/sign-up` | `{ email, authKey, wrappedKey, recoveryWrappedKey }` | `{ user, wrappedKey, token, expiresAtMs }` |
| `POST /api/auth/sign-in` | `{ email, authKey }` | `{ user, wrappedKey, token, expiresAtMs }` |
| `GET /api/auth/user` | | `{ user }` |
| `POST /api/auth/sign-out` | | nothing; revokes the token |
| `POST /api/auth/change-credentials` | `{ current: { email, authKey }, next: { email, authKey, wrappedKey } }` | `{ user, wrappedKey, token, expiresAtMs }`; revokes every other token |
| `POST /api/auth/delete-account` | `{ email, authKey }` | nothing; deletes the user and their synced data, in every app |

Sign-up allows 20 requests an hour per IP address, and sign-in 20 a minute, which changing credentials and deleting an account count towards. Past that they return 429 with a `Retry-After` header in seconds.

A token lasts 30 days, and using it for a sync or `GET /api/auth/user` starts them again, at most once a day. So `expiresAtMs` is when it expires if it goes unused.

`GET /api/auth/user` and sign-out need `Authorization: Bearer <token>`. To authenticate a request in your own backend, forward its token to `GET /api/auth/user`.

## End-to-end encryption

Starling never sees a password. `@starling/account-key` splits it in the browser into an `authKey`, sent in its place, and a key that stays on the device to unwrap the user's account key. Sign-up and sign-in only accept an `authKey`.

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

Your app chooses which fields to encrypt, and they are encrypted before StarlingDB stores them. **Starling, and the admin in its dashboard, can read every field you don't.** Record IDs, field names, and when things sync are always visible.

The client [does it for the fields you list](packages/starling-client/README.md#encrypt-fields), as the demo does with each todo's title.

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
import { sync } from "@byearlybird/starling-db";

await sync(db, async (request) => {
  const response = await fetch("https://starling.example.com/api/databases/notes/sync", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  if (!response.ok) throw new Error(`Sync failed: ${response.status}`);
  return response.json();
});
```

With `@byearlybird/starling-client/worker`, pass the same address and header as `sync.url` and `sync.headers`, and set `sync.pollMs`, to hear of other devices' changes. Keep the app and Starling on versions of StarlingDB that speak the same sync protocol.

Deleting a user deletes their databases here, but not the copies on their devices.

## License

[Apache 2.0](LICENSE)
