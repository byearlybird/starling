import { openMemory, sync } from "@byearlybird/starling-db";
import { S3Client } from "bun";
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { answerSync, readUserDatabase } from "./api/user-databases";
import { createUser, openDatabase, startSession } from "./api/user-store";
import { backUp } from "./backup";

const ada = {
  email: "ada@example.com",
  authKey: "a".repeat(43),
  wrappedKey: "w".repeat(80),
  recoveryWrappedKey: "r".repeat(80),
};

test("a restored backup has the users and their databases", async () => {
  const testDir = mkdtempSync(path.join(tmpdir(), "backup-test-"));
  const uploads = new Map<string, Uint8Array>();
  using storage = Bun.serve({
    port: 0,
    fetch: async (req) => {
      uploads.set(new URL(req.url).pathname, await req.bytes());
      return new Response(null, { headers: { etag: '"1"' } });
    },
  });
  const bucket = new S3Client({
    bucket: "backups",
    endpoint: storage.url.origin,
    accessKeyId: "id",
    secretAccessKey: "secret",
  });

  // On disk, so that the newest writes are still in the write-ahead log.
  const db = openDatabase(path.join(testDir, "sync.sqlite"));
  const usersDir = path.join(testDir, "users");
  const user = await createUser(db, ada, Date.now());
  if (!user) throw new Error("The email is taken");
  const device = await openMemory();
  device.insert("todos", "1", { title: "Buy milk" });
  await sync(device, (request) =>
    answerSync(usersDir, user.id, "app", request),
  );

  const fileName = await backUp({ db, usersDir, bucket });

  const restoredDir = path.join(testDir, "restored");
  const archive = uploads.get(`/backups/${fileName}`);
  if (!archive) throw new Error("Nothing was uploaded");
  await new Bun.Archive(archive).extract(restoredDir);
  const restoredDb = openDatabase(path.join(restoredDir, "sync.sqlite"));
  const session = await startSession(restoredDb, ada, Date.now());
  expect(session?.user.id).toBe(user.id);
  expect(
    readUserDatabase(path.join(restoredDir, "users"), user.id, "app"),
  ).toEqual([
    {
      name: "todos",
      recordCount: 1,
      records: [{ id: "1", values: { title: "Buy milk" } }],
    },
  ]);

  db.close();
  restoredDb.close();
  rmSync(testDir, { recursive: true });
});
