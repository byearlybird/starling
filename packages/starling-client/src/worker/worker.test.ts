import { expect, spyOn, test } from "bun:test";
import { openMemory, type Db, type Tx } from "@byearlybird/starling-db";
import { createWorkerClient } from "./client";
import { defineDatabase } from "./database";
import type { SyncFetch } from "./http";
import { memoryWorker } from "./memory";
import type { Port } from "./protocol";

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

const refuseToSync: SyncFetch = () => {
  throw new Error("this test wasn't meant to sync");
};

/** A page and a worker. Each file is created in memory the first time it's opened. */
function setup(fetch = refuseToSync) {
  return createWorkerClient(databases, {
    worker: () => memoryWorker(databases),
    fetch,
  });
}

/** Answers a sync request as a server would, from its copy. */
const answerFrom = (server: Db<Schema>, init: RequestInit) =>
  Response.json(server.answerSync(JSON.parse(init.body as string)));

const CLOSED = { code: "closed", message: "that database was closed" };

/** More records than one answer of a sync holds. */
const MANY = 20_000;

async function serverWithMany(): Promise<Db<Schema>> {
  const server = await openMemory<Schema>();
  server.transaction((tx) => {
    for (let n = 0; n < MANY; n++) add(tx, `t${n}`, "x".repeat(200));
  });
  return server;
}

test("mutators write, and queries read, through the worker", async () => {
  const starling = setup();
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

test("a mutator that throws writes nothing, and its call rejects with its error", async () => {
  const starling = setup();
  const db = starling.open("tasks", { file: "tasks" });
  await db.mutate.add("x", "Taken");
  await expect(db.mutate.toggle("nope")).rejects.toMatchObject({
    message: "no task nope",
  });
  await expect(db.mutate.addTwo("y", "x")).rejects.toMatchObject({
    message: "tasks/x already exists",
  });
  expect((await db.query.all()).map((task) => task.id)).toEqual(["x"]); // Not "y", because the transaction rolled back.
});

test("onChange hears every mutator and no query, and stops when asked", async () => {
  const starling = setup();
  const db = starling.open("tasks", { file: "tasks" });
  let heard = 0;
  const stop = db.onChange(() => heard++);
  await db.query.all();
  await nextTask();
  expect(heard).toBe(0);
  await db.mutate.add("a", "One");
  await db.mutate.add("b", "Two");
  await nextTask();
  expect(heard).toBe(2);
  stop();
  await db.mutate.add("c", "Three");
  await nextTask();
  expect(heard).toBe(2);
});

test("a query that is async or writes is refused, and writes nothing", async () => {
  const starling = setup();
  const db = starling.open("tasks", { file: "refused-queries" });
  await expect(db.query.late()).rejects.toMatchObject({
    code: "invalid",
    message: expect.stringContaining("must not be async"),
  });
  await expect(db.query.sneak()).rejects.toMatchObject({
    code: "invalid",
    message: "sneak is a query, so it can't write",
  });
  expect(await db.query.count()).toBe(0);
});

test("removing a file deletes it, open or not, and calls to its database then reject", async () => {
  const starling = setup();
  const db = starling.open("tasks", { file: "old" });
  await db.mutate.add("a", "One");
  await starling.removeFiles(["old"]);
  await expect(db.query.all()).rejects.toMatchObject(CLOSED);

  const again = starling.open("tasks", { file: "old" });
  expect(await again.query.count()).toBe(0);
  await again.mutate.add("a", "One");
  await again.close();
  await starling.removeFiles(["old"]);
  expect(await starling.open("tasks", { file: "old" }).query.count()).toBe(0);
  await starling.removeFiles(["never-there"]); // Nothing to delete is not an error.
});

test("a file opened while it's being removed starts empty, and stays open", async () => {
  const starling = setup();
  const old = starling.open("tasks", { file: "again" });
  await old.mutate.add("a", "Old");
  const removing = starling.removeFiles(["again"]);
  const db = starling.open("tasks", { file: "again" });
  await removing;
  expect(await db.query.count()).toBe(0);
  expect(db.closed).toBe(false);
});

test("a sync that waits for its server as its file is removed doesn't make the file again", async () => {
  const server = await openMemory<Schema>();
  const asked = Promise.withResolvers<void>();
  const resumed = Promise.withResolvers<void>();
  const starling = setup(async (_url, init) => {
    asked.resolve();
    await resumed.promise;
    return answerFrom(server, init);
  });
  const db = starling.open("tasks", {
    file: "deleted",
    sync: { url: "/api/sync" },
  });
  const refused = expect(db.sync()).rejects.toMatchObject(CLOSED);
  await asked.promise;
  await starling.removeFiles(["deleted"]);
  expect(await starling.listFiles()).toEqual([]);

  resumed.resolve();
  await refused;
  expect(await starling.listFiles()).toEqual([]);
});

test("the database's errors and the library's have a code, and a mutator's own has none", async () => {
  const starling = setup();
  const db = starling.open("tasks", { file: "errors" });
  await db.mutate.add("a", "One");
  await expect(db.mutate.add("a", "Again")).rejects.toMatchObject({
    code: "exists",
  });
  await expect(db.mutate.toggle("none")).rejects.not.toHaveProperty("code");

  expect(() => (starling.open as (name: string) => unknown)("nothing")).toThrow(
    expect.objectContaining({ code: "invalid" }),
  );
  await db.close();
  await expect(db.query.all()).rejects.toMatchObject({ code: "closed" });
});

test("a mutator's write reaches the server without a call to sync, and the status follows", async () => {
  const server = await openMemory<Schema>();
  const sent = Promise.withResolvers<void>();
  const starling = setup(async (_url, init) => {
    const response = answerFrom(server, init);
    if (server.get("tasks", "a")) sent.resolve();
    return response;
  });
  const db = starling.open("tasks", {
    file: "synced",
    sync: { url: "/api/sync" },
  });
  expect(starling.status).toBe("syncing");
  const statuses: string[] = [];
  db.onStatus((status) => statuses.push(status));
  await db.mutate.add("a", "Sent");
  await sent.promise;
  expect(server.get("tasks", "a")).toEqual({ title: "Sent", done: false });

  await db.sync();
  expect(db.status).toBe("synced");
  expect(starling.status).toBe("synced");
  expect(statuses).toContain("synced");
});

test("a sync that fails partway tells the page of the records that arrived", async () => {
  const server = await serverWithMany();
  let hasAnswered = false;
  const starling = setup(async (_url, init) => {
    if (hasAnswered) throw new Error("offline");
    hasAnswered = true;
    return answerFrom(server, init);
  });
  const db = starling.open("tasks", {
    file: "cut",
    sync: { url: "/api/sync" },
  });
  let heard = 0;
  db.onChange(() => heard++);
  await expect(db.sync()).rejects.toMatchObject({ code: "network" });
  await nextTask();

  const arrived = await db.query.count();
  expect(arrived).toBeGreaterThan(0);
  expect(arrived).toBeLessThan(MANY);
  expect(heard).toBeGreaterThan(0);
});

test("during a long sync, the page hears of the records that have arrived so far", async () => {
  const server = await serverWithMany();
  const resumed = Promise.withResolvers<void>();
  let hasAnswered = false;
  const starling = setup(async (_url, init) => {
    if (hasAnswered) await resumed.promise;
    hasAnswered = true;
    return answerFrom(server, init);
  });
  const db = starling.open("tasks", {
    file: "slow",
    sync: { url: "/api/sync" },
  });
  await new Promise<void>((resolve) => db.onChange(resolve));
  expect(db.status).toBe("syncing");
  const arrived = await db.query.count();
  expect(arrived).toBeGreaterThan(0);
  expect(arrived).toBeLessThan(MANY);

  resumed.resolve();
  await db.sync();
  expect(await db.query.count()).toBe(MANY);
});

test("a refused sync rejects with the server's HTTP status, and one with no answer is offline until a sync gets through", async () => {
  const server = await openMemory<Schema>();
  let answer: (init: RequestInit) => Response = () =>
    new Response("sign in again", { status: 401 });
  const starling = setup(async (_url, init) => answer(init));
  const db = starling.open("tasks", {
    file: "fetches",
    sync: { url: "/api/sync" },
  });
  await expect(db.sync()).rejects.toMatchObject({
    status: 401,
    message: "sync failed: 401 sign in again",
  });

  answer = () => {
    throw new TypeError("Failed to fetch");
  };
  await expect(db.sync()).rejects.toMatchObject({
    code: "network",
    message: "the sync request to /api/sync did not get an answer",
  });
  expect(db.status).toBe("offline");
  expect(starling.status).toBe("offline");

  answer = (init) => answerFrom(server, init);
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
    const starling = setup(async () => answer());
    const db = starling.open("tasks", {
      file: "refused",
      sync: { url: "/api/sync", pollMs: 1 },
    });
    await expect(db.sync()).rejects.toMatchObject({ code: "network" });
    answer = () => new Response("sign in again", { status: 401 });
    await expect(db.sync()).rejects.toMatchObject({ status: 401 });
    await expect(db.sync()).rejects.toMatchObject({ status: 401 });
    expect(logged).not.toHaveBeenCalled();

    let refusals = 0;
    answer = () => {
      refusals++;
      return new Response("no such database", { status: 400 });
    };
    while (refusals < 4) await nextTask();
    expect(logged).toHaveBeenCalledTimes(1);
    await db.close();
  } finally {
    logged.mockRestore();
  }
});

test("with pollMs, a write on the server arrives without a write here", async () => {
  const server = await openMemory<Schema>();
  const starling = setup(async (_url, init) => answerFrom(server, init));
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
  const starling = setup();
  const first = starling.open("tasks", { file: "shared" });
  const second = starling.open("tasks", { file: "shared" });
  expect(second).toBe(first);
  await first.mutate.add("a", "One");
  await first.close();
  expect(await second.query.count()).toBe(1); // Still open, because `second` hasn't closed.
  await second.close();
  await expect(second.query.count()).rejects.toMatchObject(CLOSED);
  const again = starling.open("tasks", { file: "shared" });
  expect(again).not.toBe(first);
  expect(await again.query.count()).toBe(1);
});

test("closeAll closes every database", async () => {
  const starling = setup();
  const one = starling.open("tasks", { file: "one" });
  const two = starling.open("tasks", { file: "two" });
  await starling.closeAll();
  await expect(one.query.count()).rejects.toMatchObject(CLOSED);
  await expect(two.query.count()).rejects.toMatchObject(CLOSED);
});

test("a worker that fails to load fails every call, rather than leave it waiting", async () => {
  const port: Port = { postMessage() {}, onmessage: null };
  const starling = createWorkerClient(databases, {
    worker: () => port,
    fetch: refuseToSync,
  });
  const db = starling.open("tasks", {
    file: "unloaded",
    sync: { url: "/api/sync" },
  });
  const failure = {
    code: "worker",
    message: "the worker failed to load: no such script",
  };
  const waiting = expect(db.query.count()).rejects.toMatchObject(failure);
  port.onerror!(new ErrorEvent("error", { message: "no such script" }));

  await waiting;
  await expect(db.query.count()).rejects.toMatchObject(failure);
  expect(starling.status).toBe("offline");
  // Its file may still be there, so this can't seem to have worked.
  await expect(starling.removeFiles(["other"])).rejects.toMatchObject(failure);
  await db.close();
});

test("an error in a worker that has loaded leaves it working", async () => {
  const port = memoryWorker(databases);
  const starling = createWorkerClient(databases, {
    worker: () => port,
    fetch: refuseToSync,
  });
  const db = starling.open("tasks", { file: "loaded" });
  await db.query.count();
  port.onerror?.(new ErrorEvent("error", { message: "a listener threw" }));
  expect(await db.query.count()).toBe(0);
});

// Type checks only, for `bun lint`. They never run.
async function typesOnly() {
  const starling = setup();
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
  return [toggled, all];
}
void typesOnly;
