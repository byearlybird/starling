import { afterEach, expect, spyOn, test } from "bun:test";
import type { Tx } from "@byearlybird/starling-db";
import { Db, memoryFile } from "@byearlybird/starling-db/node";
import { createClient } from "./client";
import { defineDatabase } from "./database";
import type { SyncFetch } from "./http";
import { memoryWorker } from "./memory";
import type { OpenOptions, Port } from "./protocol";

/** Lets the messages already posted between the two sides arrive. */
function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

type Task = { title: string; done: boolean };

type Schema = { tasks: Task };

function add(tx: Tx<Schema>, id: string, title: string) {
  tx.insert("tasks", id, { title, done: false });
}

const Tasks = defineDatabase<Schema>()({
  queries: {
    all: (tx) =>
      tx
        .query("tasks", { orderBy: { title: "asc" } })
        .map(({ id, values }) => ({ id, ...values })),
    count: (tx) => tx.count("tasks"),
    late: async () => 1,
    // A query's `tx` has no `insert`. This one reaches it anyway, as plain JavaScript could.
    sneak: (tx) =>
      (tx as Tx<Schema>).insert("tasks", "sneaked", {
        title: "Sneaked",
        done: false,
      }),
  },
  mutators: {
    add,
    toggle(tx, id: string) {
      const task = tx.get("tasks", id);
      if (!task) throw new Error(`no task ${id}`);
      tx.update("tasks", id, { done: !task.done });
      return !task.done;
    },
    addTwo(tx, first: string, second: string) {
      add(tx, first, first);
      add(tx, second, second); // Throws if `second` is taken.
    },
  },
});

const databases = { tasks: Tasks };

/** A page and a worker. Each file is created in memory the first time it's opened. */
function setup(fetch?: SyncFetch) {
  // Each test says how its database is opened.
  const starling = createClient(databases, {
    worker: () => memoryWorker(databases),
    device: "laptop",
    open: { tasks: (options: OpenOptions) => options },
    fetch,
  });
  return { starling };
}

/** Answers a sync request as a server would, from its copy. */
const answerFrom = (server: Db<Schema>, init: RequestInit) =>
  Response.json(server.answerSync(JSON.parse(init.body as string)));

async function rejection(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("it resolved");
}

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("actions write, and queries read, through the worker", async () => {
  const { starling } = setup();
  const db = starling.open("tasks", { file: "tasks" });
  await db.mutate.add("b", "Call mum");
  await db.mutate.add("a", "Buy milk");
  expect(await db.mutate.toggle("a")).toBe(true);
  expect(await db.query.all()).toEqual([
    { id: "a", title: "Buy milk", done: true },
    { id: "b", title: "Call mum", done: false },
  ]);
  expect(await db.query.count()).toBe(2);
});

test("an action that throws writes nothing, and its call rejects with its error", async () => {
  const { starling } = setup();
  const db = starling.open("tasks", { file: "tasks" });
  await db.mutate.add("x", "Taken");
  expect(await rejection(db.mutate.toggle("nope"))).toBe("no task nope");
  expect(await rejection(db.mutate.addTwo("y", "x"))).toBe(
    "tasks/x already exists",
  );
  expect((await db.query.all()).map((task) => task.id)).toEqual(["x"]); // Not "y", because the transaction rolled back.
});

test("onChange hears every action, and stops when asked", async () => {
  const { starling } = setup();
  const db = starling.open("tasks", { file: "tasks" });
  let heard = 0;
  const stop = db.onChange(() => heard++);
  await db.mutate.add("a", "One");
  await db.mutate.add("b", "Two");
  await nextTask();
  expect(heard).toBe(2);
  stop();
  await db.mutate.add("c", "Three");
  await nextTask();
  expect(heard).toBe(2);
});

test("a query tells no one: a mutator that writes tells the page", async () => {
  const { starling } = setup();
  const db = starling.open("tasks", { file: "reads" });
  let heard = 0;
  db.onChange(() => heard++);
  await db.query.all();
  await db.query.count();
  await nextTask();
  expect(heard).toBe(0);
  await db.mutate.add("a", "One");
  await nextTask();
  expect(heard).toBe(1);
});

test("an async query is refused", async () => {
  const { starling } = setup();
  const db = starling.open("tasks", { file: "async" });
  expect(await rejection(db.query.late())).toContain("must not be async");
});

test("a query that writes is refused, and writes nothing", async () => {
  const { starling } = setup();
  const db = starling.open("tasks", { file: "sneak" });
  expect(await rejection(db.query.sneak())).toBe(
    "sneak is a query, so it can't write",
  );
  expect(await db.query.count()).toBe(0);
});

test("every error that the library throws has a code, as core's do", async () => {
  const { starling } = setup();
  const code = (promise: Promise<unknown>) =>
    promise.catch((error) => error.code);
  const db = starling.open("tasks", { file: "codes" });
  expect(await code(db.query.late())).toBe("invalid");
  expect(await code(db.query.sneak())).toBe("invalid");
  expect(() => (starling.open as (name: string) => unknown)("nothing")).toThrow(
    expect.objectContaining({ code: "invalid" }),
  );
  expect(() =>
    starling.open("tasks", {
      file: "never-polls",
      sync: { url: "/api/sync", pollMs: -1 },
    }),
  ).toThrow(expect.objectContaining({ code: "invalid" }));
  expect(() =>
    createClient(databases, {
      worker: () => null as never,
      device: "",
      open: {} as never,
    }),
  ).toThrow(expect.objectContaining({ code: "invalid" }));
  await db.close();
  expect(await code(db.query.all())).toBe("closed");
});

test("the client in memory needs no worker", async () => {
  const starling = createClient(databases, {
    worker: () => memoryWorker(databases),
    device: "laptop",
    open: { tasks: () => ({ file: "memory" }) },
  });
  const db = starling.open("tasks");
  expect(starling.file("tasks")).toBe("memory");
  await db.mutate.add("a", "One");
  expect(await db.query.count()).toBe(1);
});

test("destroy deletes a database's file, open or not, and its calls then reject", async () => {
  const { starling } = setup();
  const db = starling.open("tasks", { file: "old" });
  await db.mutate.add("a", "One");
  await db.destroy();
  expect(await rejection(db.query.all())).toBe("that database was closed");

  const again = starling.open("tasks", { file: "old" });
  expect(await again.query.count()).toBe(0);
  await again.mutate.add("a", "One");
  await again.close();
  await starling.open("tasks", { file: "old" }).destroy(); // Opened again only to destroy it.
  expect(await starling.open("tasks", { file: "old" }).query.count()).toBe(0);
  await starling.open("tasks", { file: "never-there" }).destroy(); // Nothing to delete is not an error.
});

test("a database opened only to be destroyed never syncs", async () => {
  let requests = 0;
  globalThis.fetch = (async () => {
    requests++;
    return new Response("no", { status: 500 });
  }) as unknown as typeof fetch;
  const { starling } = setup();
  await starling
    .open("tasks", { file: "left", sync: { url: "/api/sync" } })
    .destroy();
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(requests).toBe(0);
});

test("an error keeps its code, and a refused sync its status, across the worker", async () => {
  const { starling } = setup();
  globalThis.fetch = (async () =>
    new Response("sign in again", { status: 401 })) as unknown as typeof fetch;
  const db = starling.open("tasks", {
    file: "errors",
    sync: { url: "/api/sync" },
  });
  await db.mutate.add("a", "One");
  // `add` inserts, so a second one with the same ID fails in the database.
  expect(
    await db.mutate.add("a", "Again").catch((error) => error),
  ).toMatchObject({
    code: "exists",
    message: "tasks/a already exists",
  });
  expect(await db.sync().catch((error) => error)).toMatchObject({
    status: 401,
    message: "sync failed: 401 sign in again",
  });
  // An error the app's own code threw has neither.
  const plain = await db.mutate.toggle("none").catch((error) => error);
  expect("code" in plain || "status" in plain).toBe(false);
});

test("it syncs with the server after each action, and reports its status", async () => {
  const server = new Db<Schema>(memoryFile(), "server");
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer key",
    );
    return answerFrom(server, init);
  }) as typeof fetch;

  const { starling } = setup();
  const db = starling.open("tasks", {
    file: "synced",
    sync: { url: "/api/sync", headers: { Authorization: "Bearer key" } },
  });
  expect(starling.status).toBe("syncing");
  const statuses: string[] = [];
  db.onStatus((status) => statuses.push(status));
  await db.mutate.add("a", "Sent");
  await db.sync();
  expect(server.get("tasks", "a")).toEqual({ title: "Sent", done: false });
  expect(db.status).toBe("synced");
  expect(starling.status).toBe("synced");
  expect(statuses).toContain("synced");
});

test("onChange is called during a long sync, a few times a second, and for one that fails", async () => {
  const server = new Db<Schema>(memoryFile(), "server");
  server.transaction((tx) => {
    for (let n = 0; n < 20_000; n++) add(tx, `t${n}`, "x".repeat(200));
  });
  let left = Infinity;
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    if (left === 0) throw new Error("offline");
    left--;
    return answerFrom(server, init);
  }) as typeof fetch;

  // The connection drops partway. The page still hears of the records that arrived.
  const { starling } = setup();
  left = 6;
  const cut = starling.open("tasks", {
    file: "cut",
    sync: { url: "/api/sync" },
  });
  let heard = 0;
  cut.onChange(() => heard++);
  await rejection(cut.sync());
  await nextTask();
  const arrived = await cut.query.count();
  expect(arrived).toBeGreaterThan(0);
  expect(arrived).toBeLessThan(20_000);
  expect(heard).toBe(1);

  // While an answer takes its time, the page hears of what arrived before it.
  left = Infinity;
  const answer = globalThis.fetch;
  let resume = () => {};
  const held = new Promise<void>((resolve) => (resume = resolve));
  let requests = 0;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (++requests === 7) await held;
    return answer(url, init);
  }) as typeof fetch;
  const slow = starling.open("tasks", {
    file: "slow",
    sync: { url: "/api/sync" },
  });
  await new Promise<void>((resolve) => slow.onChange(resolve));
  expect(requests).toBe(7);
  expect(slow.status).toBe("syncing");
  resume();
  await slow.sync();
  expect(await slow.query.count()).toBe(20_000);
});

test("a server that's down makes it offline, until a sync gets through", async () => {
  const { starling } = setup();
  globalThis.fetch = (async () => {
    throw new TypeError("Failed to fetch");
  }) as unknown as typeof fetch;
  const db = starling.open("tasks", {
    file: "down",
    sync: { url: "/api/sync" },
  });
  expect(await rejection(db.sync())).toBe(
    "the sync request to /api/sync did not get an answer",
  );
  expect(db.status).toBe("offline");
  expect(starling.status).toBe("offline");

  const server = new Db<Schema>(memoryFile(), "server");
  globalThis.fetch = (async (_url: string, init: RequestInit) =>
    answerFrom(server, init)) as typeof fetch;
  await db.sync();
  expect(db.status).toBe("synced");
  expect(starling.status).toBe("synced");
});

test("a sync that the server refuses is logged once, but not one that's offline or signed out", async () => {
  const logged = spyOn(console, "error").mockImplementation(() => {});
  try {
    let answer = (): Response => {
      throw new TypeError("Failed to fetch");
    };
    const { starling } = setup(async () => answer());
    const db = starling.open("tasks", {
      file: "refused",
      sync: { url: "/api/sync", pollMs: 1 },
    });
    await rejection(db.sync());
    answer = () => new Response("sign in again", { status: 401 });
    await rejection(db.sync());
    await rejection(db.sync());
    expect(logged).not.toHaveBeenCalled();

    let refusals = 0;
    answer = () => {
      refusals++;
      return new Response("no such database", { status: 400 });
    };
    while (refusals < 4) await nextTask();
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls[0]).toEqual([
      "Couldn't sync refused",
      expect.objectContaining({ status: 400 }),
    ]);
    await db.close();
  } finally {
    logged.mockRestore();
  }
});

test("a fetch given to the client sends every request of a sync, from the page", async () => {
  const server = new Db<Schema>(memoryFile(), "server");
  globalThis.fetch = (async () => {
    throw new Error("the worker's own fetch was used");
  }) as unknown as typeof fetch;
  const sent: { url: string; headers: Record<string, string> }[] = [];
  const { starling } = setup(async (url, init) => {
    sent.push({ url, headers: init.headers });
    return answerFrom(server, init);
  });
  const db = starling.open("tasks", {
    file: "page-fetch",
    sync: {
      url: "https://sync.example/api/sync",
      headers: { "earlybird-app": "tasks" },
    },
  });
  await db.mutate.add("a", "Sent");
  await db.sync();
  expect(server.get("tasks", "a")).toEqual({ title: "Sent", done: false });
  expect(db.status).toBe("synced");
  expect(sent[0]).toEqual({
    url: "https://sync.example/api/sync",
    headers: { "Content-Type": "application/json", "earlybird-app": "tasks" },
  });
});

test("through the page's fetch, a refused sync keeps its status, and a failed one goes offline", async () => {
  let answer: () => Promise<Response> = async () =>
    new Response("sign in again", { status: 401 });
  const { starling } = setup(() => answer());
  const db = starling.open("tasks", {
    file: "page-fetch-errors",
    sync: { url: "/api/sync" },
  });
  expect(await db.sync().catch((error) => error)).toMatchObject({
    status: 401,
    message: "sync failed: 401 sign in again",
  });

  answer = async () => {
    throw new TypeError("Load failed");
  };
  expect(await db.sync().catch((error) => error)).toMatchObject({
    code: "network",
    message: "the sync request to /api/sync did not get an answer",
  });
  expect(db.status).toBe("offline");
});

test("with pollMs, a write on the server arrives without a write here", async () => {
  const server = new Db<Schema>(memoryFile(), "server");
  const { starling } = setup(async (_url, init) => answerFrom(server, init));
  expect(() =>
    starling.open("tasks", {
      file: "never-polls",
      sync: { url: "/api/sync", pollMs: 0 },
    }),
  ).toThrow("sync.pollMs must be more than 0, not 0");

  const db = starling.open("tasks", {
    file: "polled",
    sync: { url: "/api/sync", pollMs: 5 },
  });
  await db.sync();
  const arrived = new Promise<void>((resolve) => db.onChange(resolve));
  server.insert("tasks", "b", { title: "From another device", done: false });
  await arrived;
  expect(await db.query.all()).toEqual([
    { id: "b", title: "From another device", done: false },
  ]);
  await db.close();
});

test("opening a file twice gives one handle, which closes when both have closed", async () => {
  const { starling } = setup();
  const first = starling.open("tasks", { file: "shared" });
  const second = starling.open("tasks", { file: "shared" });
  expect(second).toBe(first);
  await first.mutate.add("a", "One");
  await first.close();
  expect(await second.query.count()).toBe(1); // Still open, because `second` hasn't closed.
  await second.close();
  expect(await rejection(second.query.count())).toBe(
    "that database was closed",
  );
  const again = starling.open("tasks", { file: "shared" });
  expect(again).not.toBe(first);
  expect(await again.query.count()).toBe(1);
});

test("closing the client closes every database", async () => {
  const { starling } = setup();
  const one = starling.open("tasks", { file: "one" });
  const two = starling.open("tasks", { file: "two" });
  await starling.close();
  expect(await rejection(one.query.count())).toBe("that database was closed");
  expect(await rejection(two.query.count())).toBe("that database was closed");
});

test("a worker that fails to load fails every call, rather than leave it waiting", async () => {
  const port: Port = { postMessage() {}, onmessage: null };
  const starling = createClient(databases, {
    worker: () => port,
    open: { tasks: (options: OpenOptions) => options },
  });
  const db = starling.open("tasks", {
    file: "unloaded",
    sync: { url: "/api/sync" },
  });
  const waiting = db.query.count().catch((error) => error);
  port.onerror!(new ErrorEvent("error", { message: "no such script" }));

  const failure = {
    code: "worker",
    message: "the worker failed to load: no such script",
  };
  expect(await waiting).toMatchObject(failure);
  expect(await db.query.count().catch((error) => error)).toMatchObject(failure);
  expect(starling.status).toBe("offline");
  // Its file may still be there, so this can't seem to have worked.
  const other = starling.open("tasks", { file: "other" });
  expect(await other.destroy().catch((error) => error)).toMatchObject(failure);
  await db.close();
});

test("an error in a worker that has loaded leaves it working", async () => {
  const port = memoryWorker(databases);
  const starling = createClient(databases, {
    worker: () => port,
    open: { tasks: (options: OpenOptions) => options },
  });
  const db = starling.open("tasks", { file: "loaded" });
  await db.query.count();
  port.onerror?.(new ErrorEvent("error", { message: "a listener threw" }));
  expect(await db.query.count()).toBe(0);
});

// Type checks only, for `bun check`. They never run.
async function typesOnly() {
  const { starling } = setup();
  const db = starling.open("tasks", { file: "types" });
  const toggled: boolean = await db.mutate.toggle("a");
  const all: { id: string; title: string; done: boolean }[] =
    await db.query.all();
  // @ts-expect-error: `add` takes an ID and a title
  await db.mutate.add("only one");
  // @ts-expect-error: no such mutator
  await db.mutate.remove("a");
  // @ts-expect-error: a mutator isn't a query
  await db.query.add("a", "One");
  defineDatabase<Schema>()({
    queries: {
      // @ts-expect-error: a query's transaction can't write
      writes: (tx) => tx.insert("tasks", "a", { title: "One", done: false }),
    },
    mutators: {},
  });
  // @ts-expect-error: no such kind of database
  starling.open("notes", { file: "notes" });
  // @ts-expect-error: the page never sees the transaction
  db.tx;
  // @ts-expect-error: the opener takes options, not a promise of them
  starling.open("tasks", Promise.resolve({ file: "later" }));
  // @ts-expect-error: the opener takes an argument
  starling.open("tasks");
  createClient(databases, {
    worker: () => null as never,
    device: "laptop",
    // @ts-expect-error: every database needs an opener
    open: {},
  });
  // The device name may be left out.
  createClient(databases, {
    worker: () => null as never,
    open: { tasks: () => ({ file: "x" }) },
  });
  createClient(databases, {
    worker: () => null as never,
    device: "laptop",
    // @ts-expect-error: an opener takes one argument at most
    open: { tasks: (file: string, url: string) => ({ file, sync: { url } }) },
  });
  // @ts-expect-error: `add` takes strings
  await db.mutate.add("a", 1);
  return [toggled, all];
}
void typesOnly;
