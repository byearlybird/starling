import {
  Db,
  type SyncReply,
  type SyncRequest,
} from "@byearlybird/starling-db/wasm";
import type { Collection, UserDatabase } from "@starling/contract";
import type { Database } from "./database";
import { openDatabaseFile } from "./database-file";

const MAX_RECORDS_PER_COLLECTION = 100;

/** The first sync makes the database. A sync that fails changes nothing. */
export function answerSync(
  db: Database,
  userId: string,
  name: string,
  request: SyncRequest,
): SyncReply {
  return db.transactionSync(() => {
    // The update changes nothing, but without one, RETURNING gives no row for a database that exists.
    const { id } = db.sql
      .exec<{ id: number }>(
        `INSERT INTO databases (user_id, name, size_bytes, modified_at_ms) VALUES (?, ?, 0, ?)
         ON CONFLICT (user_id, name) DO UPDATE SET name = name RETURNING id`,
        userId,
        name,
        Date.now(),
      )
      .one();
    return withOpenDatabase(db, id, (open) => open.answerSync(request));
  });
}

export function listUserDatabases(
  db: Database,
  userId: string,
): UserDatabase[] {
  return db.sql
    .exec<UserDatabase>(
      `SELECT name, size_bytes AS sizeBytes, modified_at_ms AS modifiedAtMs
       FROM databases WHERE user_id = ? ORDER BY name`,
      userId,
    )
    .toArray();
}

/** `null` if the user has no such database. */
export function readUserDatabase(
  db: Database,
  userId: string,
  name: string,
): Collection[] | null {
  const [found] = db.sql
    .exec<{ id: number }>(
      "SELECT id FROM databases WHERE user_id = ? AND name = ?",
      userId,
      name,
    )
    .toArray();
  if (!found) return null;

  return withOpenDatabase(db, found.id, (open) =>
    open.collections().map((collection) => ({
      name: collection,
      recordCount: open.count(collection),
      records: open.query(collection, { limit: MAX_RECORDS_PER_COLLECTION }),
    })),
  );
}

function withOpenDatabase<Result>(
  db: Database,
  databaseId: number,
  act: (open: Db) => Result,
): Result {
  const open = new Db(openDatabaseFile(db.sql, databaseId));
  try {
    return act(open);
  } finally {
    open.close();
  }
}
