# @byearlybird/starling-client

An app's side of [Starling](https://github.com/byearlybird/starling), a backend-as-a-service in a box.

```bash
npm install @byearlybird/starling-client @byearlybird/starling-db
```

It signs users up and in, keeps them signed in, and syncs their [StarlingDB](https://starlingdb.dev) databases, which it runs in a web worker:

```ts
import { createAccountKey, createStarlingClient } from "@byearlybird/starling-client";

const starling = createStarlingClient(databases, {
  app: "my-app",
  worker,
  // Left out, it's the page's own origin, for an app whose server hosts Starling.
  url: "https://starling.example.com",
  // Only if the app works signed out: copies what was made then into the account.
  join: async (local, joined) =>
    joined.notes.mutate.addMissing(await local.notes.query.all()),
});

export const { client, account } = starling;

// Sign up
const newAccount = await createAccountKey({ email, password });
// Have the user save newAccount.recoveryCode, then:
await account.signUp(email, newAccount);

// Or sign in
await account.signIn({ email, password });
```

In React, the hooks show the files of whoever is signed in, and render again when that changes:

```tsx
import { createStarlingHooks } from "@byearlybird/starling-client/react";

const { useDatabase, useQuery, useSession } = createStarlingHooks(starling);

function Notes() {
  const session = useSession(); // signed-out, signed-in or ended
  const notes = useDatabase("notes");
  const { data } = useQuery("notes", "all");
  // …
}
```

Without React, open a database for `account.session.target` with `client.open("notes", target)`, and hear of a new session with `account.subscribe`.

[The worker's README](src/worker/README.md) shows how to write `databases` and `worker`. Each database is kept under its name in `databases`, on the device and in Starling; `files` names what differs. To test an app with its databases in memory, pass `worker: () => memoryWorker(databases)` from `@byearlybird/starling-client/worker/memory`. [The React README](src/react/README.md) covers what the hooks give.

For a signed-in user, `account.session.target` says whose files to open, and holds the key to their [private fields](#encrypt-fields). If Starling refuses the user's token, `account.session` turns to `ended`: their data stays on the device, and syncs again once they sign in. Signing out deletes the device's copy, so ask first if `account.hasUnsyncedChanges()`.

An action that Starling refuses rejects with an `ORPCError`, whose `code` is `UNREACHABLE` if Starling can't be reached. Signing in over someone else's data rejects with an `OtherAccountError`.

`describeError` gives the message to show the user for these, and `null` for anything else, which may be a bug:

```ts
try {
  await account.signIn({ email, password });
} catch (error) {
  const message = describeError(error);
  if (message === null) console.error(error);
  show(message ?? "Something went wrong.");
}
```

## Call your own backend

While `account.session.kind` is `signed-in`, `account.session.token` says who the user is. Send it with a request to your own backend, which passes it to Starling's `GET /api/auth/user` as `Authorization: Bearer <token>`. That answers with the `user`, or 401 if the token is no longer good. **Anyone who holds the token can sync as the user**, so send it nowhere else. Read it for each request, as it changes when they sign in again.

## Open databases by ID

`createStarlingClient` opens a fixed set of databases, which suits most apps. One that needs a database per document can use the lower-level `createAccount` with [the worker's `createClient`](src/worker/README.md). The app then has to sync, close and delete its databases itself, and **any it misses stay on the device after signing out**. [The folders test](https://github.com/byearlybird/starling/blob/main/packages/starling-server/src/api/sync-client.test.ts) is a full example.

## Encrypt fields

**Starling can read every field you don't list.** Name a collection's private fields where you define its database:

```ts
export const databases = {
  notes: defineDatabase<{ notes: Note }>()({
    privateFields: { notes: ["title", "text"] },
    queries: { all: (tx) => tx.query("notes") }, // gives each title and text as written
    mutators: { … },
  }),
};
```

A signed-in user's private fields are encrypted as they're written and decrypted as they're read, so queries and mutators need nothing more. Four things to know:

- A query can't filter or sort by a private field. Do that with the records it returns.
- What's written signed out is stored as it is, on the device only. It's encrypted when `join` copies it into an account.
- A value that was altered, or moved from another record or field, fails the whole query.
- Making a field private, or no longer private, doesn't convert what's already stored, and **reading it then fails or gives ciphertext**. Decide before you have users, or copy the data into a new database.

## Versions

0.9.0 adds `describeError`. 0.8.0 encrypts the fields a database lists in `privateFields`, and no longer exports `/fields`. What an app encrypted with `/fields` reads back only if its `place` was `JSON.stringify([collection, id, field])` and its text was the value's JSON. 0.7.0 exports `createAccount`, and gives a signed-in session its `token`. 0.6.0 replaces `connect` with `createStarlingClient`, which also makes the worker's client, and `createClientInMemory` with `memoryWorker`. 0.5.0 is a new package under an old name. Up to 0.4.0 it was the client of [Starling](https://github.com/byearlybird/starling), which signs in with an emailed code, and nothing carries over.

## Publish it

Raise the version in `package.json`, and push a tag such as `client-v0.9.0`. `bun run --filter @byearlybird/starling-client build` makes the package in `dist/`.
