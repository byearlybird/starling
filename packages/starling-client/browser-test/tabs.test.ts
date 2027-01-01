// On real files in Chromium. Two workers of one page stand in for two tabs, as Web Locks,
// BroadcastChannel and OPFS treat them the same.
import { expect, test, vi } from "vite-plus/test";
import { createWorkerClient } from "../src/worker/client";
import { databases } from "./databases";

function openTab(file: string) {
  const worker = new Worker(new URL("./database.worker.ts", import.meta.url), {
    type: "module",
  });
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

test("tabs that write at once lose no write", async () => {
  const file = newFile();
  const [first, second] = [openTab(file), openTab(file)];
  await first.db.mutate.add("a");
  const writes = Array.from({ length: 100 }, () => [
    first.db.mutate.increment("a"),
    second.db.mutate.increment("a"),
  ]);
  await Promise.all(writes.flat());
  expect(await first.db.query.read("a")).toBe(200);
});

test("a tab that goes away during its calls frees the file", async () => {
  const file = newFile();
  const [first, second] = [openTab(file), openTab(file)];
  await first.db.mutate.add("a");
  for (let n = 0; n < 100; n++) void first.db.mutate.increment("a");
  await first.db.query.read("a");
  for (let n = 0; n < 100; n++) void first.db.mutate.increment("a");
  first.kill();
  expect(await second.db.query.read("a")).toBeGreaterThanOrEqual(100);
});

test("the first write asks the browser to keep the data, once", async () => {
  const persist = vi
    .spyOn(navigator.storage, "persist")
    .mockResolvedValue(true);
  const { db } = openTab(newFile());
  await db.query.read("a");
  expect(persist).not.toHaveBeenCalled();
  await db.mutate.add("a");
  await db.mutate.increment("a");
  expect(persist).toHaveBeenCalledOnce();
});

test("a file that another tab has open can be deleted", async () => {
  const file = newFile();
  const [first, second] = [openTab(file), openTab(file)];
  await first.db.mutate.add("a");
  expect(await second.db.query.read("a")).toBe(0);
  await first.removeFiles([file]);
  expect(await second.listFiles()).not.toContain(file);
});
