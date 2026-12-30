// Runs in the browser. Two workers of one page stand in for two tabs, as Web Locks, BroadcastChannel
// and OPFS treat them the same.
import { createWorkerClient } from "../src/worker/client";
import { databases } from "./databases";

function openTab(file: string) {
  const worker = new Worker("/workers/database.worker.js", { type: "module" });
  const client = createWorkerClient(databases, {
    worker: () => worker,
    fetch: () => Promise.reject(new Error("this test wasn't meant to sync")),
  });
  return {
    db: client.open("counters", { file }),
    listFiles: client.listFiles,
    removeFiles: client.removeFiles,
    kill: () => worker.terminate(),
  };
}

const newFile = () => `${crypto.randomUUID()}.starling`;

function expectEqual(actual: unknown, expected: unknown): void {
  if (actual !== expected)
    throw new Error(`got ${String(actual)}, not ${String(expected)}`);
}

const tests: Record<string, () => Promise<void>> = {
  async "tabs that write at once lose no write"() {
    const file = newFile();
    const [first, second] = [openTab(file), openTab(file)];
    await first.db.mutate.add("a");
    const writes = Array.from({ length: 100 }, () => [
      first.db.mutate.increment("a"),
      second.db.mutate.increment("a"),
    ]);
    await Promise.all(writes.flat());
    expectEqual(await first.db.query.read("a"), 200);
  },

  async "a tab that goes away during its calls frees the file"() {
    const file = newFile();
    const [first, second] = [openTab(file), openTab(file)];
    await first.db.mutate.add("a");
    for (let n = 0; n < 100; n++) void first.db.mutate.increment("a");
    await first.db.query.read("a");
    for (let n = 0; n < 100; n++) void first.db.mutate.increment("a");
    first.kill();
    const count = (await second.db.query.read("a")) ?? 0;
    expectEqual(count >= 100, true);
  },

  async "the first write asks the browser to keep the data, once"() {
    let asked = 0;
    navigator.storage.persist = () => {
      asked++;
      return Promise.resolve(true);
    };
    const { db } = openTab(newFile());
    await db.query.read("a");
    expectEqual(asked, 0);
    await db.mutate.add("a");
    await db.mutate.increment("a");
    expectEqual(asked, 1);
  },

  async "a file that another tab has open can be deleted"() {
    const file = newFile();
    const [first, second] = [openTab(file), openTab(file)];
    await first.db.mutate.add("a");
    expectEqual(await second.db.query.read("a"), 0);
    await first.removeFiles([file]);
    expectEqual((await second.listFiles()).includes(file), false);
  },

  async "a tab on starling-client 0.11 gives up the file it keeps"() {
    const file = newFile();
    const wanted = Promise.withResolvers<void>();
    const channel = new BroadcastChannel(`starlingdb:${file}`);
    channel.onmessage = ({ data }) => {
      if (data === "want") wanted.resolve();
    };
    const held = Promise.withResolvers<void>();
    void navigator.locks.request(`starlingdb:${file}`, () => {
      held.resolve();
      return wanted.promise;
    });
    await held.promise;
    const { db } = openTab(file);
    await db.mutate.add("a");
    expectEqual(await db.query.read("a"), 0);
  },
};

Object.assign(window, { tests });
