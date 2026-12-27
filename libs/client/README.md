# @byearlybird/starling-client

An app's side of [Sync](https://github.com/byearlybird/sync), a backend-as-a-service in a box.

```bash
npm install @byearlybird/starling-client @starlingdb/core @starlingdb/worker
```

It signs users up and in, keeps them signed in, and tells [`@starlingdb/worker`](https://starlingdb.dev) which files to open and how they sync:

```ts
import { createClient } from "@starlingdb/worker";
import { connect, createAccountKey, type DataTarget } from "@byearlybird/starling-client";

const sync = connect({ app: "my-app", url: "https://sync.example.com" });

const client = createClient(databases, {
  worker,
  fetch: sync.fetch,
  open: {
    notes: (target: DataTarget) =>
      sync.openOptions(target, { file: "notes", database: "notes" }),
  },
});

export const account = sync.openAccount({
  open: (target) => client.open("notes", target),
  // Only if the app works signed out: copies what was made then into the account.
  join: async (local, joined) => joined.mutate.addMissing(await local.query.all()),
});

// Sign up
const newAccount = await createAccountKey({ email, password });
// Have the user save newAccount.recoveryCode, then:
await account.signUp(email, newAccount);

// Or sign in
await account.signIn({ email, password });

// Show the files of whoever is signed in
account.subscribe(() => render(account.session));
```

For a signed-in user, `account.session.target` holds the `fieldKey` to [encrypt private fields](#encrypt-fields) with. If Sync refuses the user's token, `account.session` turns to `ended`: their data stays on the device, and syncs again once they sign in. Signing out deletes the device's copy, so ask first if `account.hasUnsyncedChanges()`.

An action that Sync refuses rejects with an `ORPCError`, whose `code` is `UNREACHABLE` if Sync can't be reached. Signing in over someone else's data rejects with an `OtherAccountError`. The `message` of both is fit to show.

With `@starlingdb/react`, pass `keepMs: 0` to `createHooks`. Signing out deletes files, and by default the hooks hold on to one for a second, and give it to whoever signs back in by then.

## Encrypt fields

**Sync can read every field you don't encrypt.** `target` here is a signed-in user's `account.session.target`:

```ts
import { decryptText, encryptText } from "@byearlybird/starling-client/fields";

// Synchronous, so it works in a query or mutator. The place names the record and field.
const field = { fieldKey: target.fieldKey, place: `todos/${id}/title` };
const ciphertext = encryptText("Call Grace", field);
decryptText(ciphertext, field); // throws if it was altered, or is another field's
```

## Versions

0.5.0 is a new package under an old name. Up to 0.4.0 it was the client of [Starling](https://github.com/byearlybird/starling), which signs in with an emailed code, and nothing carries over.

## Publish it

Raise the version in `package.json`, and push a tag such as `client-v0.5.0`. `bun run --filter @byearlybird/starling-client build` makes the package in `dist/`.
