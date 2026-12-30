# @byearlybird/starling-client/worker

This entry runs [StarlingDB](https://starlingdb.dev) in a web worker, so you don't have to write the worker
yourself.

StarlingDB stores its files through synchronous file handles. Browsers give out those handles only
in a dedicated worker. So every app needs a worker, plus code to call it from the page. This entry
is that code:

- You define each kind of database once: its queries and its mutators.
- The worker serves the definitions.
- The page calls the queries and mutators, with types.

It also syncs each database with Starling and keeps the two in step.

## Three files

```ts
// db.ts: imported by both the page and the worker
import { defineDatabase } from "@byearlybird/starling-client/worker";

type Task = { title: string; done: boolean };

export const Tasks = defineDatabase<{ tasks: Task }>()({
  queries: {
    all: (tx) => tx.query("tasks"),
  },
  mutators: {
    add: (tx, title: string) =>
      tx.insert("tasks", crypto.randomUUID(), { title, done: false }),
    toggle: (tx, id: string) =>
      tx.update("tasks", id, { done: !tx.get("tasks", id)?.done }),
  },
});

export const databases = { tasks: Tasks };
```

```ts
// db.worker.ts
import { serve } from "@byearlybird/starling-client/worker/serve";
import { databases } from "./db";

serve(databases);
```

```ts
// client.ts: the page's side
import { createStarlingClient } from "@byearlybird/starling-client";
import { databases } from "./db";

export const { client, account } = createStarlingClient(databases, {
  url: "https://starling.example.com",
  worker: () =>
    new Worker(new URL("./db.worker.ts", import.meta.url), { type: "module" }),
  open: { tasks: () => "tasks" }, // names each database
});
const db = client.open("tasks");

await db.mutate.add("Buy milk"); // (title: string) => Promise<void>
const all = await db.query.all(); // Found<Task>[]
db.onChange(() => render()); // after a write here or in another tab, or a sync
```

Bundlers (Vite, webpack, Parcel) find a worker by the form
`new Worker(new URL(..., import.meta.url))`, so that line stays in your code. Create the client when
its module loads, and import it wherever you use it.

Bun doesn't find it, so bundle the worker yourself with `bundleWorkers`, and serve its files from one
folder:

```ts
import { bundleWorkers } from "@byearlybird/starling-client/bundle-workers";

await bundleWorkers({
  entrypoints: ["src/db.worker.ts"], // makes db.worker.js, and adds StarlingDB's WebAssembly file
  isDevelopment: false,
  outdir: "dist/workers", // or leave it out, and serve the `outputs` it returns
});
```

The page then starts it with `new Worker("/workers/db.worker.js", { type: "module" })`.

## Queries and mutators

- **The schema is the type argument:** `defineDatabase<{ tasks: Task }>()`. Every `tx` gets its
  types from it. The second pair of brackets is there because TypeScript can't take the schema from
  you and work out the rest in one call.
- **A query reads.** Its `tx` has no methods that write, so a query that writes doesn't compile. A
  query tells no one.
- **A mutator is one transaction.**
  - Everything it writes commits together. If it throws, nothing commits.
  - No other tab's write comes between its reads and its writes.
  - If it wrote anything, the database then syncs, and other tabs are told.
- **Both run in the worker.**
  - They can't use the page's variables.
  - They must not be async. The library refuses an async query or mutator.
  - Their arguments and return values are copied between page and worker, so they must be plain
    data.
  - `tx` is the first argument, and it lasts for that call only. The page never passes it.
- **On the page,** queries are under `db.query` and mutators are under `db.mutate`.
  - Each returns a promise. You call `add: (tx, title: string) => …` as
    `await db.mutate.add("…")`.
  - You can use any name. A query called `sync` is `db.query.sync`, so it can't clash with the
    handle's own `db.sync`.
  - `Handle<typeof Tasks>` is the type of what `open` returns.

- **`privateFields` lists what to encrypt,** such as `privateFields: { tasks: ["title"] }`, beside
  `queries` and `mutators`. Both see plain values, and only what's stored is encrypted. A query
  can't filter or sort by a private field. [More on encrypting fields](../../README.md#encrypt-fields).

## Opening a database

The `open` option has an opener for each database: a function that returns its name. Starling takes
names of up to 64 lowercase letters, digits, `-` and `_`. If the opener takes an argument, you name
the database by the opener's name plus that argument everywhere:

```ts
open: {
  home: () => "home",
  project: (id: string) => `project-${id}`,
}

client.open("home");
client.open("project", id);
```

- **An opener takes at most one argument.** To pass several values, put them in an object.
- **No two databases may have the same name,** as they'd sync with the same one in Starling.
- **Don't rename a key of `databases` or a database** once the app has users. What was made under
  the old name stays there, and a device that's signed out can't sign in while it holds a database
  whose key is gone.
- **`client.open`** returns the database at once. Its calls wait until it's open. If it's already
  open, you get the same handle. It closes once every `open` of it has closed, or when the user
  signs in or out.
- **While it's open and someone is signed in, it syncs:** when it opens, after each write here, and
  every five seconds to hear of other devices' writes.
- **The first write on a page asks the browser to keep the data,** with `navigator.storage.persist()`.
  Otherwise a browser may delete it when the device runs low on space. Chrome and Safari decide by
  themselves, and Firefox asks the user. If the answer is no, everything still works, and
  `await navigator.storage.persisted()` is `false`.
- **`client.remove("project", id)`** deletes a database's file from this browser, and closes it if
  it's open. What was synced stays in Starling.

A call rejects with the error its query or mutator threw in the worker. An error from the database
keeps its `code`, such as `"exists"` or `"not-found"`. So does every error this library throws:
`"invalid"` for a call it can't make, such as an async query, and `"closed"` for a database that
was closed. A sync that got no answer has the code `"network"`. One that the server refused has
`"http"`, and its HTTP `status`. If the worker's script fails to load, every call rejects with the
code `"worker"`.

## Status

- `db.status` is one of:
  - `syncing`
  - `synced`
  - `offline`: the last sync failed, and it will try again. If the server refused it, other than with a
    401, the reason is in the console.
- `client.status` is the worst status across all your open databases, for a single badge in the
  app.
- `db.sync()` syncs now. It resolves once the database is in step, and rejects if it can't get there.

## What your app must handle

- When a database opens, closes or is deleted. `client.remove` deletes one.
- Calls to its own server that aren't syncs, such as invites.
- A read-then-write that spans two databases. Read from one, and pass the result to a mutator of the
  other.

## Testing an app

`memoryWorker` (from `@byearlybird/starling-client/worker/memory`) takes a worker's place. It runs the worker's half
in the same process, on databases in memory. It needs no worker and no OPFS, so it works in Bun, Node
or a test runner's DOM:

```ts
import { memoryWorker } from "@byearlybird/starling-client/worker/memory";

const databases = { tasks: Tasks };
const { client } = createStarlingClient(databases, {
  worker: () => memoryWorker(databases),
  open: { tasks: () => "tasks" },
});
const db = client.open("tasks");
await db.mutate.add("Buy milk");
```

Each `memoryWorker` has files of its own. To have several share them, as a browser's tabs do, make
one `memoryFiles()` (from the same entry) and pass it to each: `memoryWorker(databases, files)`.

Outside a browser, also pass `url`, and a `storage` with `localStorage`'s `getItem` and `setItem`.
