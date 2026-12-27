# @byearlybird/starling-client/react

React hooks for [the worker's client](../worker/README.md). They give you a client's databases, what the
databases hold, and how they sync.

## Setup

`createHooks` makes the hooks for a client. Every hook then knows each database's queries and
mutators, and how each database is opened. See [its README](../worker/README.md) for the client, the
database definitions and the worker file.

```ts
// client.ts
import { createHooks } from "@byearlybird/starling-client/react";
import { createClient } from "@byearlybird/starling-client/worker";
import { databases } from "./db";

export const client = createClient(databases, {
  worker: () => new Worker(new URL("./db.worker.ts", import.meta.url), { type: "module" }),
  device, // a name for this browser's copy, which your app makes once and stores
  open: {
    tasks: () => ({ file: "tasks.starling", sync: { url: "/api/sync" } }),
    project: (id: string) => ({
      file: `project-${id}.starling`,
      sync: { url: `/api/projects/${id}/sync` },
    }),
  },
});

export const {
  useDatabase,
  useQueries,
  useQuery,
  useSuspenseQueries,
  useSuspenseQuery,
  useSyncStatus,
} = createHooks(client);
```

You don't need a provider, because the hooks hold the client. Render the app as it is.

With `createStarlingClient`, call `createStarlingHooks(starling)` on what it returns instead. Its
`useQuery`, `useSuspenseQuery`, `useDatabase` and `useSyncStatus` name a database by its name alone,
such as `useQuery("tasks", "all")`, and show the files of whoever is signed in. `useSession` gives
the account's session. Everything below about results and loading holds for them too.

## Hooks

```tsx
function Tasks() {
  const { data: tasks } = useQuery("tasks", "all"); // loads again after each change, local or synced
  const db = useDatabase("tasks");
  const status = useSyncStatus(); // "syncing" | "synced" | "offline"
  if (!tasks) return null;
  return <List tasks={tasks} onAdd={(title) => db.mutate.add(title)} />;
}
```

### Name a database the way `client.open` does

A database whose opener takes no argument is its name: `"tasks"`. One whose opener takes an argument
is the pair: `["project", id]`.

```tsx
const { data: name } = useQuery(["project", id], "name");
const { data: tasks } = useQuery(["project", id], "tasks", done); // a query's arguments come last
const project = useDatabase(["project", id]);

useQuery(id ? ["project", id] : null, "tasks"); // null opens nothing
```

### What each hook gives

| Hook                                                 | Gives                                                                                               |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `useQuery(database, query, ...args)`                 | The query's result: `status`, `data` and `error`. It loads again after each change to the database. |
| `useSuspenseQuery(database, query, ...args)`         | The same query, for a component inside `<Suspense>`. Its `data` is always set.                      |
| `useQueries(name, openWith, query, ...args)`         | One result for each database in a list.                                                             |
| `useSuspenseQueries(name, openWith, query, ...args)` | The same list, for a component inside `<Suspense>`. Each `data` is always set.                      |
| `useDatabase(database)`                              | The database, to call its mutators and `sync`.                                                      |
| `useSyncStatus()`                                    | The worst status across every open database, for a single badge.                                    |
| `useSyncStatus(database)`                            | That database's own status.                                                                         |

### Read a query with `useQuery`

`useQuery` gives a result with `status`, `data` and `error`. They work like the ones in TanStack
Query and SWR:

```tsx
const { status, data, error } = useQuery(["project", id], "tasks");
if (status === "pending") return <Spinner />;
if (status === "error") return <p>{String(error)}</p>;
return <List tasks={data} />; // `data` is set, because `status` is "success"
```

| `status`    | `data`                  | `error`             |
| ----------- | ----------------------- | ------------------- |
| `"pending"` | `undefined`             | `undefined`         |
| `"success"` | What the query returned | `undefined`         |
| `"error"`   | `undefined`             | Why the load failed |

`status` is `"pending"`:

- until the first load
- after the database or the arguments change, until the new data loads
- while `database` is `null`

After a write, the last data stays until the new data arrives.

### Wait for a query with `useSuspenseQuery`

Use `useSuspenseQuery` in a component inside `<Suspense>`. The component waits until the query has
loaded, so `data` is always set. If a load fails, the error goes to the nearest error boundary.

```tsx
function Tasks({ id }: { id: string }) {
  const { data: tasks } = useSuspenseQuery(["project", id], "tasks");
  return <List tasks={tasks} />;
}

<ErrorBoundary fallback={<p>Couldn't load the tasks.</p>}>
  <Suspense fallback={<Spinner />}>
    <Tasks id={id} />
  </Suspense>
</ErrorBoundary>;
```

### Read one query from many databases

To show a list, give each database its own component. Each one calls `useQuery`, and renders again
only when its own data changes:

```tsx
function ProjectRow({ id }: { id: string }) {
  const { data: name } = useQuery(["project", id], "name");
  return <li>{name ?? "…"}</li>;
}

<ul>
  {ids.map((id) => (
    <ProjectRow key={id} id={id} />
  ))}
</ul>;
```

When you need every result in one place, such as to sort the list by name, use `useQueries`:

```tsx
const names = useQueries("project", ids, "name");
const sorted = ids.map((id, i) => ({ id, name: names[i].data })).sort(byName);
```

- **The second argument is the list.** Each entry is what the opener takes, so there is one database
  for each entry. Here, they are the project IDs.
- **You get a list of results, in the same order.** Each has `status`, `data` and `error`, as
  `useQuery` gives.
- **The query's own arguments come last,** and are the same for every database:
  `useQueries("project", ids, "tasks", done)`.
- **When an entry leaves the list, its database closes.**

Each result has its own `status`. To know whether the whole list has loaded, check them all:

```tsx
const loading = names.some((result) => result.status === "pending");
```

Inside `<Suspense>`, use `useSuspenseQueries`. It takes the same arguments. The component waits
until every database has loaded, so each `data` is set. If a load fails, the error goes to the
nearest error boundary.

```tsx
const names = useSuspenseQueries("project", ids, "name");
names.map((result) => result.data); // every name
```

### Write with `useDatabase`

`useDatabase` gives the database's `mutate`, `query` and `sync`. Use it for what doesn't load again:
a mutator, `db.sync()`, or a query you call once in an event handler.

- **You get it at once, never `undefined`.** A call made before the database is open waits for it.
- **The hook closes the database,** so what you get has no `close`.
- **A mutator returns a promise.** Catch the errors you can do something about:

  ```tsx
  <AddForm onAdd={(title) => project.mutate.add(title).catch(showError)} />
  ```

- **Pass a mutator its arguments yourself.** `onClick={db.mutate.clear}` passes the click event,
  which can't be copied to the worker. Write `onClick={() => db.mutate.clear()}`.

### When a database is open

A database is open while a component that names it is mounted, and for a second after. Components
that name the same file share one handle.

A database syncs only while it's open. So keep a hook mounted for each database that should stay in
step.

Outside a component's lifetime, use the client itself. `client.open("project", id)` names a database
the same way the hooks do. To delete one, `client.open("project", id).destroy()`.

## How a query loads

- **A query loads again when what it names changes:** the database's file, the query, or its
  arguments. Arguments are compared by value, so `{ done: true }` written inline doesn't load again
  on each render. They must be plain data.
- **`useQuery` never shows another query's data.** After the database or the arguments change, its
  `status` is `"pending"` until the new data loads. Data that arrives late is dropped.
- **Components share a query.** Components that ask for the same database, query and arguments
  share one load and one result.
- **A result is kept for a second after its last component unmounts.** Its database stays open for
  that second too. A component that mounts in that second shows the data at once, unless the file was destroyed. To change the
  time, pass `keepMs`: `createHooks(client, { keepMs: 5000 })`.
- **Loading again keeps what didn't change.** Parts of the data that equal the last data are the
  same objects as before. So a memoized row renders again only when its record changed.

## Notes

- **Openers are called on each render,** so keep them quick and simple. Work out anything slow, such
  as a key derived with WebCrypto, before you create the client. A top-level `await` works for this.
- **Only the file name is compared** between renders. A database stays open as long as its opener
  returns the same file.
- **StrictMode** mounts every component twice in development. Closing waits a moment, so the second
  mount reuses what the first mount opened instead of opening it again.
- **Nothing closes the client.** It starts its worker when the first database is opened, and lives as
  long as the page.

## Testing

`memoryWorker` from `@byearlybird/starling-client/worker/memory` takes a worker's place, on databases in memory. Make
the client with it, and pass that to `createHooks`:

```ts
const client = createClient(databases, {
  worker: () => memoryWorker(databases),
  open: { tasks: () => ({ file: "tasks.starling" }) },
});
const { useDatabase, useQuery } = createHooks(client);
```
