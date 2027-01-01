import { checkFile } from "@byearlybird/starling-db/testing";
import { expect, test } from "bun:test";
import { openDatabase } from "./database";
import { openDatabaseFile } from "./database-file";
import { listDatabases } from "./user-databases";

test("a file kept in chunks holds what was written, across their edges", () => {
  const db = openDatabase(":memory:");
  db.run(
    `INSERT INTO users (id, email, auth_key_hash, wrapped_key, recovery_wrapped_key, created_at_ms)
     VALUES ('ada', 'ada@example.com', '', '', '', 0)`,
  );
  db.run(
    "INSERT INTO databases (id, user_id, name, size_bytes, modified_at_ms) VALUES (1, 'ada', 'notes', 0, 0)",
  );

  const file = openDatabaseFile(db, { id: 1, sizeBytes: 0 }, 5);
  const written = checkFile(file, { steps: 300, span: 40_000 });
  file.close();

  const stored = { name: "notes", sizeBytes: written.length, modifiedAtMs: 5 };
  expect(listDatabases(db, "ada")).toEqual([stored]);
  const reopened = openDatabaseFile(
    db,
    { id: 1, sizeBytes: written.length },
    6,
  );
  const read = new Uint8Array(written.length);
  reopened.read(read, { at: 0 });
  expect<Uint8Array>(read).toEqual(written);
  db.close();
});
