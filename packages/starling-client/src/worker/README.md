# @byearlybird/starling-client/worker

This entry runs [StarlingDB](https://starlingdb.dev) in a web worker, so you don't have to write the worker
yourself.

StarlingDB stores its files through synchronous file handles. Browsers give out those handles only
in a dedicated worker. So every app needs a worker, plus code to call it from the page. This entry
is that code:

- You define each kind of database once: its queries and its mutators.
- The worker serves the definitions.
- The page calls the queries and mutators, with types.

It can also sync each database with a server and keep the two in step.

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
    add: (tx, title: string) => tx.insert("tasks", crypto.randomUUID(), { title, done: false }),
    toggle: (tx, id: string) => tx.update("tasks", id, { done: !tx.get("tasks", id)?.done }),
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
import { createClient } from "@byearlybird/starling-client/worker";
import { databases } from "./db";

export const client = createClient(databases, {
  worker: () => new Worker(new URL("./db.worker.ts", import.meta.url), { type: "module" }),
  open: {
    tasks: () => ({ file: "tasks.starling" }), // how each database is opened, stated once
  },
});
const db = client.open("tasks");

await db.mutate.add("Buy milk"); // (title: string) => Promise<void>
const all = await db.query.all(); // Found<Task>[]
db.onChange(() => render()); // after a write here or in another tab, or a sync
```

Bundlers (Vite, webpack, Parcel) find a worker by the form
`new Worker(new URL(..., import.meta.url))`, so that line stays in your code. Nothing starts until
you open a database. So you can create the client when its module loads, and import it wherever you
use it.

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

The `open` option of `createClient` has an opener for each database. An opener is a function that
returns the database's options. If the opener takes an argument, you name the database by the
opener's name plus that argument everywhere:

```ts
open: {
  tasks: () => ({ file: "tasks.starling", sync: { url: "/api/sync" } }),
  project: (id: string) => ({ file: `project-${id}.starling`, sync: { url: `/api/projects/${id}/sync` } }),
}

client.open("tasks");
client.open("project", id);
```

An opener takes at most one argument. To pass several values, put them in an object. The options
are:

| Option         |                                                                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `file`         | The file's name in this origin's OPFS, as you'd pass it to core's `open`, such as `tasks.starling`.                                         |
| `sync.url`     | Each request of a sync is POSTed here. The server answers with `db.answerSync`'s reply.                                                     |
| `sync.headers` | Sent with every sync request, for example `Authorization`. An object, because it crosses to the worker as a message.                        |
| `sync.pollMs`  | Also syncs this many milliseconds after each sync ends, to hear of other devices' writes.                                                   |
| `fieldKey`     | Encrypts the definition's `privateFields`: 32 bytes, in base64. Without it they're stored as they are, and the database can't sync.         |

For databases that sync with Starling, `createStarlingClient` from [the client](../../README.md) makes this client and fills these in.

- **`client.open`** returns the database at once. Its calls wait until it's open. If the file is
  already open, you get the same handle. It closes once every `open` of it has closed.
- **An opener is synchronous.** If a file name takes work to find, work it out before you create the
  client, for example with a top-level `await`.
- **`db.destroy()`** closes a database and deletes its file from this browser. To delete one
  that isn't open, open it and destroy it at once: `client.open("project", id).destroy()`. Opened
  and destroyed in one go, it never syncs.
- **`client.file`** gives the name of the file that holds a database.

### Sending sync requests from the page

The worker sends each sync request with its own `fetch`. To send them from the page instead, pass
`fetch` to `createClient`. Use this for a `fetch` that works only on the page. For example, Tauri's
HTTP plugin sends requests from the app, and keeps the server's cookies:

```ts
import { fetch } from "@tauri-apps/plugin-http";

const client = createClient(databases, {
  worker: () => new Worker(new URL("./db.worker.ts", import.meta.url), { type: "module" }),
  fetch, // each request goes from the worker to the page, and the answer back
  open: {
    tasks: () => ({
      file: "tasks.starling",
      sync: { url: "https://starling.example.com/sync", pollMs: 5000 },
    }),
  },
});
```

`fetch` sends to `sync.url` only. Set `sync.pollMs` so that other devices' changes arrive.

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

- When a database opens, closes or is deleted. `db.destroy()` deletes one.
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
const client = createClient(databases, {
  worker: () => memoryWorker(databases),
  open: { tasks: () => ({ file: "tasks.starling" }) },
});
const db = client.open("tasks");
await db.mutate.add("Buy milk");
```
