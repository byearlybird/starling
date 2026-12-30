# @byearlybird/starling-client

An app's side of [Starling](https://github.com/byearlybird/starling), a backend-as-a-service in a box.

```bash
npm install @byearlybird/starling-client @byearlybird/starling-db
```

It signs users up and in, keeps them signed in, and syncs their [StarlingDB](https://starlingdb.dev) databases, which it runs in a web worker:

```ts
import {
  createAccountKey,
  createStarlingClient,
} from "@byearlybird/starling-client";

export const starling = createStarlingClient(databases, {
  // Left out, it's the page's own origin, for when a proxy serves both from one address.
  url: "https://starling.example.com",
  worker: () =>
    new Worker(new URL("./db.worker.ts", import.meta.url), { type: "module" }),
  // Names each database, on the device and in Starling.
  open: {
    home: () => "home",
    project: (id: string) => `project-${id}`,
  },
});
const { client, account } = starling;

client.open("home");
client.open("project", id);

// Sign up
const newAccount = await createAccountKey({ email, password });
// Have the user save newAccount.recoveryCode, then:
await account.signUp(email, newAccount);

// Or sign in
await account.signIn({ email, password });
```

[The worker's README](src/worker/README.md) shows how to write `databases` and the worker, and what a database can do.

In React, the hooks name a database the same way, and render again when its data or the user changes:

```tsx
import { createStarlingHooks } from "@byearlybird/starling-client/react";

const { useDatabase, useQuery, useSession } = createStarlingHooks(starling);

function Project({ id }: { id: string }) {
  const session = useSession(); // signed-out, signed-in or ended
  const project = useDatabase(["project", id]);
  const { data: tasks } = useQuery(["project", id], "tasks");
  // …
}
```

[The React README](src/react/README.md) covers what the hooks give.

## Signing in and out

`client.open` opens the data of whoever is signed in. The account looks after the files, so an app has nothing to copy or clean up:

- **Signed out,** a database works, but only on this device.
- **Signing in or up** moves what was made signed out into the account: each database into the account's database of the same name. A record that the account already has, or has deleted, stays as it is. So two devices' databases merge if they share a name, and stay apart if each is named with a new ID.
- **Signing out** deletes the device's copy, so ask first if `account.hasUnsyncedChanges()`.
- **If Starling refuses the user's token,** `account.session` turns to `ended`. Their data stays on the device, and syncs again once they sign in.

Each of these but the last closes every open database. The hooks open them again; without React, do so when `account.subscribe` tells you of a new session.

An action that Starling refuses rejects with a `StarlingError`, whose `code` says why, such as `EMAIL_TAKEN`, or `UNREACHABLE` if Starling can't be reached. Signing in over someone else's data rejects with an `OtherAccountError`.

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
- What's written signed out is stored as it is, on the device only. It's encrypted when it moves into an account.
- A value that was altered, or moved from another record or field, fails the whole query.
- Making a field private, or no longer private, doesn't convert what's already stored, and **reading it then fails or gives ciphertext**. Decide before you have users, or copy the data into a new database.

## Versions

0.13.0 needs StarlingDB 0.8 and Starling 0.7. StarlingDB 0.8 has a new sync protocol, so update the server and the app together: until both are, nothing syncs. Devices keep their data. `client.remove(name, arg)` replaces `client.open(name, arg).destroy()`. 0.12.0 needs StarlingDB 0.7, so update both. Its `memoryWorker` takes `files`, such as `memoryFiles()`, in place of a StarlingDB adapter. Devices keep their data. 0.11.0 replaces the `ORPCError` export with `StarlingError`, which has the same `code`s, and rejects with a plain `Error` when Starling crashes. 0.10.0 opens any number of databases from one `createStarlingClient`, and encrypts with one key per account, so it can't read what earlier versions encrypted: start with new databases. `open` replaces `files` and `join`, and `app`, `createAccount`, `createClient`, `createHooks`, `LOCAL` and a session's `target` are gone. It needs StarlingDB 0.6, and adds `bundleWorkers`. 0.9.0 adds `describeError`. 0.8.0 encrypts the fields a database lists in `privateFields`, and no longer exports `/fields`. What an app encrypted with `/fields` reads back only if its `place` was `JSON.stringify([collection, id, field])` and its text was the value's JSON. 0.7.0 exports `createAccount`, and gives a signed-in session its `token`. 0.6.0 replaces `connect` with `createStarlingClient`, which also makes the worker's client, and `createClientInMemory` with `memoryWorker`. 0.5.0 is a new package under an old name. Up to 0.4.0 it was the client of [Starling](https://github.com/byearlybird/starling), which signs in with an emailed code, and nothing carries over.

## Publish it

Raise the version in `package.json`. Merging that to `main` publishes it, then creates its tag and GitHub release. `bun run --filter @byearlybird/starling-client build` makes the package in `dist/`.
