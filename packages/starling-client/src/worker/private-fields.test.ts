import { memory, open } from "@byearlybird/starling-db";
import { Db, memoryFile } from "@byearlybird/starling-db/node";
import { expect, test } from "bun:test";
import { createClient } from "./client";
import { defineDatabase } from "./database";
import { memoryWorker } from "./memory";
import type { OpenOptions } from "./protocol";

type Page = { day: string; text: string; tags: string[] };
type Schema = { pages: Page };

const databases = {
  diary: defineDatabase<Schema>()({
    privateFields: { pages: ["text", "tags"] },
    queries: {
      read: (tx, id: string) => tx.get("pages", id),
      on: (tx, day: string) => tx.query("pages", { where: { day } }),
      countOn: (tx, day: string) => tx.count("pages", { where: { day } }),
      withText: (tx, text: string) => tx.query("pages", { where: { text } }),
      countTagged: (tx, tag: string) =>
        tx.count("pages", {
          where: { any: [{ day: "" }, { all: [{ tags: { contains: tag } }] }] },
        }),
      byDayAndText: (tx) =>
        tx.query("pages", { orderBy: [{ day: "asc" }, { text: "asc" }] }),
    },
    mutators: {
      add: (tx, id: string, page: Page) => tx.insert("pages", id, page),
      edit: (tx, id: string, changes: Partial<Page>) =>
        tx.update("pages", id, changes),
    },
  }),
};

const page: Page = { day: "2026-09-01", text: "met Grace", tags: ["work"] };
const keyOf = (byte: number) => new Uint8Array(32).fill(byte).toBase64();
const fieldKey = keyOf(1);

/** A page and its worker, with a way past them to what the files hold. */
function createDevice(server = createServer()) {
  const adapter = memory();
  const client = createClient(databases, {
    worker: () => memoryWorker(databases, adapter),
    fetch: server.fetch,
    open: { diary: (options: OpenOptions) => options },
  });
  return {
    open: (options: Partial<OpenOptions> = {}) =>
      client.open("diary", { file: "diary", fieldKey, ...options }),
    stored: () => open<Schema>("diary", { adapter }),
  };
}

function createServer() {
  const db = new Db<Schema>(memoryFile(), "server");
  let requestCount = 0;
  return {
    db,
    requestCount: () => requestCount,
    async fetch(_url: string, init: { body: string }): Promise<Response> {
      requestCount++;
      return Response.json(db.answerSync(JSON.parse(init.body)));
    },
  };
}

test("private fields are stored as ciphertext and read back as they were", async () => {
  const device = createDevice();
  const db = device.open();
  await db.mutate.add("1", page);

  const stored = await (await device.stored()).use((held) => held.get("pages", "1"));
  expect(stored?.day).toBe(page.day);
  expect(JSON.stringify(stored)).not.toMatch(/Grace|work/);

  expect(await db.query.read("1")).toEqual(page);
  expect(await db.query.on(page.day)).toEqual([{ id: "1", values: page }]);
  expect(await db.query.countOn(page.day)).toBe(1);
});

// Made by the notebook's own encryption, which this replaced. Its users' data is in this form, so it
// has to stay readable.
test("reads what the notebook encrypted before this was part of the client", async () => {
  const device = createDevice();
  const stored = await device.stored();
  await stored.use((held) =>
    held.insert("pages", "1", {
      day: "2026-09-01",
      text: "yTWnVVTEDllqZyb8d6CUXX5HuUToK9RHiEbElcmWiM0GbTd2GYwtB3XBbg5k4bvIIgxe",
      tags: "e1yCpkem40A4RYX_husokocCf_uPUbmj7ip62RcCP5gYIF3C0xwoq9lsYk8qG0O7" as never,
    }),
  );

  expect(await device.open().query.read("1")).toEqual(page);
});

test("devices that edit different fields keep both edits, through a server that reads neither", async () => {
  const server = createServer();
  const sync = { url: "/sync" };
  const laptop = createDevice(server).open({ sync });
  const phone = createDevice(server).open({ sync });
  await laptop.mutate.add("1", page);
  await laptop.sync();
  await phone.sync();

  await laptop.mutate.edit("1", { text: "met Ada" });
  await phone.mutate.edit("1", { tags: ["home"] });
  await laptop.sync();
  await phone.sync();
  await laptop.sync();

  const merged = { ...page, text: "met Ada", tags: ["home"] };
  expect(await laptop.query.read("1")).toEqual(merged);
  expect(await phone.query.read("1")).toEqual(merged);
  const held = new TextDecoder("latin1").decode(server.db.toBytes());
  expect(held).toContain(page.day);
  expect(held).not.toMatch(/Grace|met Ada/);
});

test("a value moved to another record or field, or never encrypted, is refused", async () => {
  const device = createDevice();
  const db = device.open();
  await db.mutate.add("1", page);
  await db.mutate.add("2", page);
  const stored = await device.stored();
  const read = (id: string) => stored.use((held) => held.get("pages", id)!);
  const replaceText = (text: unknown) =>
    stored.use((held) => held.update("pages", "2", { text: text as string }));

  await replaceText((await read("1")).text);
  await expect(db.query.read("2")).rejects.toThrow();
  await replaceText((await read("2")).tags);
  await expect(db.query.read("2")).rejects.toThrow();
  await replaceText("written by the server");
  await expect(db.query.read("2")).rejects.toThrow();
  await replaceText(1);
  await expect(db.query.read("2")).rejects.toThrow("pages.text is not encrypted");
});

test("each open file uses its own key, and another's opens nothing", async () => {
  const device = createDevice();
  const ada = device.open({ file: "ada" });
  const bob = device.open({ file: "bob", fieldKey: keyOf(2) });
  await ada.mutate.add("1", page);
  await bob.mutate.add("1", { ...page, text: "met Bob" });
  expect(await ada.query.read("1")).toEqual(page);
  expect(await bob.query.read("1")).toEqual({ ...page, text: "met Bob" });

  await ada.close();
  const withBobsKey = device.open({ file: "ada", fieldKey: keyOf(2) });
  await expect(withBobsKey.query.read("1")).rejects.toThrow();
});

test("without a key, values are stored as they are and never sync", async () => {
  const server = createServer();
  const device = createDevice(server);
  const local = device.open({ fieldKey: undefined });
  await local.mutate.add("1", page);
  const stored = await device.stored();
  expect(await stored.use((held) => held.get("pages", "1"))).toEqual(page);

  const synced = createDevice(server).open({
    fieldKey: undefined,
    sync: { url: "/sync" },
  });
  await expect(synced.mutate.add("1", page)).rejects.toMatchObject({
    code: "invalid",
  });
  await expect(synced.sync()).rejects.toThrow("needs a fieldKey to sync");
  expect(server.requestCount()).toBe(0);
});

test.each([
  ["with a key", fieldKey],
  ["without one", undefined],
])("a query can't filter or sort by a private field, %s", async (_, fieldKey) => {
  const { query } = createDevice().open({ fieldKey });
  const refused = { code: "invalid", message: expect.stringContaining("private") };
  await expect(query.withText("met Grace")).rejects.toMatchObject(refused);
  await expect(query.countTagged("work")).rejects.toMatchObject(refused);
  await expect(query.byDayAndText()).rejects.toMatchObject(refused);
});

/** Never called. `bun check` fails if one of these compiles. */
function _typeErrors() {
  const none = { queries: {}, mutators: {} };
  // @ts-expect-error no such collection
  defineDatabase<Schema>()({ ...none, privateFields: { notes: ["text"] } });
  // @ts-expect-error no such field
  defineDatabase<Schema>()({ ...none, privateFields: { pages: ["title"] } });
}
void _typeErrors;
