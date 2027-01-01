# Starling

A backend-as-a-service in a box. So far: user accounts and tokens for your app, a synced copy of each user's [StarlingDB](https://starlingdb.dev) databases, a key for each user to encrypt them with, and a dashboard to manage them.

**Each app has a Starling of its own.** An account's one key encrypts all of its data, so a second app on the same Starling could read the first one's.

Install [Vite+](https://viteplus.dev/guide/), which brings its own Node and pnpm, then:

```bash
vp install
cp apps/starling/.env.example apps/starling/.env
```

Set `ADMIN_PASSWORD` in that `.env`, then:

```bash
vp run dev
```

That runs Starling and the demo, a todo list that uses it: open http://localhost:3001 for the app, and http://localhost:3000/admin for the dashboard. `vp run dev:starling` and `vp run dev:demo` run one alone. Both deploy to [Cloudflare Workers](https://developers.cloudflare.com/workers/). Here, Starling runs in Cloudflare's own runtime, and keeps its data in `apps/starling/.cloudflare/state/`, which you can delete to start afresh.

`vp run test` runs the tests, with those of Starling's API in both Cloudflare's runtime and Node. `vp run test:browser` runs those that need a browser, after `vp exec --filter @byearlybird/starling-client playwright install --only-shell chromium` once. `vp check` checks the formatting, lint and types, with types that `vp install` generates from `apps/starling/cloudflare.config.ts`.

Run everything from the root of the repository. It's a monorepo of pnpm workspaces:

- `apps/`, what you run:
  - `apps/starling`: Starling itself, the API and the dashboard, with its settings in `.env.example`. `src/api` is the same wherever it runs, and `src/cloudflare` and `src/node` are its two hosts.
  - `apps/demo`: an example todo list that signs its users up and in through Starling, and syncs their todos between devices
- `packages/`, what other projects install:
  - `packages/starling-client`: an app's side of Starling, published as `@byearlybird/starling-client`. See [its README](packages/starling-client/README.md).
- `libs/`, what only this repository uses. A published package bundles what it needs of them:
  - `libs/contract`: the API contract, in parts for auth, sync and the dashboard, imported as `@starling/contract`
  - `libs/account-key`: the keys made from a user's password, imported as `@starling/account-key`

## Run it on your Cloudflare account

Use the Workers Paid plan for more than a trial: each device checks for changes every few seconds, which soon uses up the free one's daily requests.

```bash
cd apps/starling
cp .env.example .env.production.local
```

Set a strong `ADMIN_PASSWORD` in `.env.production.local`, then:

```bash
vp exec cf auth login
vp run deploy --secrets-file .env.production.local
```

It prints Starling's address, and the dashboard is at `/admin`. To update Starling, run `vp run deploy`, which keeps the settings.

Its data is in [Durable Objects](https://developers.cloudflare.com/durable-objects/): one for all the accounts, and one for each database that a user syncs. Each holds up to 10 GB, and Cloudflare can restore each to any point in the last 30 days. Deleting the Worker deletes them all, and those backups too.

The demo is a Worker too, with only files to serve. From `apps/demo`, with Starling's address:

```bash
VITE_STARLING_URL=https://starling.example.workers.dev vp run deploy
```

### Deploy it automatically

CI can deploy Starling and the demo each time `main` changes, once its checks pass. Deploy both by hand once first, then in the repository's settings on GitHub, under **Secrets and variables > Actions**, add:

- the secret `CLOUDFLARE_API_TOKEN`: an [API token](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/#api-token) made with the **Edit Cloudflare Workers** template
- the secret `CLOUDFLARE_ACCOUNT_ID`: your [account ID](https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/)
- the variable `STARLING_URL`: Starling's address, for the demo. Without it, nothing is deployed.

## Run it in Node

Starling doesn't depend on Cloudflare. It also runs on any machine with Node 26 and a disk. This is a way out rather than a supported way to host it, so Cloudflare comes first.

```bash
vp run --filter @starling/starling build:node
vp run --filter @starling/starling start:node
```

It reads the same settings, from `.env` or the environment, as well as `PORT` (3000 unless set) and `DATA_DIRECTORY` (`data` unless set), which holds everything it stores. Run one process at a time, behind a proxy that adds HTTPS. Starling then sees only the proxy's address, so all visitors share one rate limit. Nothing moves data between Cloudflare and Node yet.

## Use it from an app

[`@byearlybird/starling-client`](packages/starling-client/README.md) signs users in, syncs their databases and encrypts their fields. It does everything below for you.

## Auth API

Send and receive JSON, with a `Content-Type: application/json` header on any body. Failures are `{ code, status, message }`, plus oRPC's own `defined` flag: `message` is fit to show, and `code` is for your app to act on, such as `EMAIL_TAKEN`.

`libs/contract` defines every route's path, input, reply and custom error codes as an [oRPC](https://orpc.dev) contract. The server implements it, and the dashboard and `@byearlybird/starling-client` are typed from it.

| Request                             | Body                                                                    | Returns                                                               |
| ----------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `POST /api/auth/sign-up`            | `{ email, authKey, wrappedKey, recoveryWrappedKey }`                    | `{ user, wrappedKey, token, expiresAtMs }`                            |
| `POST /api/auth/sign-in`            | `{ email, authKey }`                                                    | `{ user, wrappedKey, token, expiresAtMs }`                            |
| `GET /api/auth/user`                |                                                                         | `{ user }`                                                            |
| `POST /api/auth/sign-out`           |                                                                         | nothing; revokes the token                                            |
| `POST /api/auth/change-credentials` | `{ current: { email, authKey }, next: { email, authKey, wrappedKey } }` | `{ user, wrappedKey, token, expiresAtMs }`; revokes every other token |
| `POST /api/auth/delete-account`     | `{ email, authKey }`                                                    | nothing; deletes the user and their synced data                       |

Sign-up allows 20 requests an hour per IP address, and sign-in 20 a minute, which changing credentials and deleting an account count towards. Past that they return 429 with a `Retry-After` header in seconds.

A token lasts 30 days, and using it for a sync or `GET /api/auth/user` starts them again, at most once a day. So `expiresAtMs` is when it expires if it goes unused.

`GET /api/auth/user` and sign-out need `Authorization: Bearer <token>`. To authenticate a request in your own backend, forward its token to `GET /api/auth/user`.

## End-to-end encryption

Starling never sees a password. [`@byearlybird/starling-client`](packages/starling-client/README.md) splits it in the browser into an `authKey`, sent in its place, and a key that stays on the device to unwrap the user's account key. Sign-up and sign-in only accept an `authKey`.

```ts
// Sign up
const newAccount = await createAccountKey({ email, password });
// Have the user save newAccount.recoveryCode, then:
await account.signUp(email, newAccount);

// Sign in
await account.signIn({ email, password });
```

Either way, the device then holds the account key, 32 bytes that encrypt the user's data.

Your app chooses which fields to encrypt, and they are encrypted before StarlingDB stores them. **Starling, and the admin in its dashboard, can read every field you don't.** Record IDs, field names, and when things sync are always visible.

The client [does it for the fields you list](packages/starling-client/README.md#encrypt-fields), as the demo does with each todo's title.

### Changing an email or password

The email is part of how a user's keys are made, so a new email needs new keys as much as a new password does. Either way, ask for the current password:

```ts
await account.changeLogin({
  currentPassword,
  email: newEmail,
  password: newPassword,
}); // or only one
```

The user keeps their ID, data and recovery code. Their other devices are signed out, and any reset link stops working.

### Forgotten passwords

In the dashboard, **Reset password** makes a link to send to the user. It works once, within an hour. On the page it opens, they set a new password with their recovery code and keep their data. The same code works next time.

Without the code, they can only start over: that deletes their synced data and gives them a new user ID. **Nobody can recover data for a user who has lost both their password and their recovery code.**

## Sync API

`POST /api/databases/<name>/sync` syncs one of the signed-in user's StarlingDB databases, with the same `Authorization` header. The first sync creates it. Your app picks the name: up to 64 lowercase letters, digits, `-` and `_`.

```ts
import { sync } from "@byearlybird/starling-db";

await sync(db, async (request) => {
  const response = await fetch(
    "https://starling.example.com/api/databases/notes/sync",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(request),
    },
  );
  if (!response.ok) throw new Error(`Sync failed: ${response.status}`);
  return response.json();
});
```

Keep the app and Starling on versions of StarlingDB that speak the same sync protocol.

Deleting a user deletes their databases here, but not the copies on their devices.

## License

[Apache 2.0](LICENSE)
