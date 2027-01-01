import type { Db, SyncReply, SyncRequest } from "@byearlybird/starling-db";
import { openFile } from "@byearlybird/starling-db/node";
import type { Collection, UserDatabase } from "@starling/contract";
import { openDatabaseFile, type StoredDatabase } from "./database-file";
import type { Database } from "./store";

const MAX_RECORDS_PER_COLLECTION = 100;

/**
 * The first sync makes the database. One that fails leaves nothing behind, not even a new database.
 * Only pass the ID of a user who exists.
 */
export function answerSync(
  db: Database,
  userId: string,
  name: string,
  request: SyncRequest,
  nowMs: number,
): SyncReply {
  return db.transaction(() => {
    db.run(
      `INSERT INTO databases (user_id, name, size_bytes, modified_at_ms) VALUES (?, ?, 0, ?)
       ON CONFLICT DO NOTHING`,
      userId,
      name,
      nowMs,
    );
    const stored = findStoredDatabase(db, userId, name);
    if (!stored) throw new Error(`Database ${name} wasn't made`);
    return withOpenDatabase(db, stored, nowMs, (database) =>
      database.answerSync(request),
    );
  });
}

/** Sorted by name. */
export function listDatabases(db: Database, userId: string): UserDatabase[] {
  return db.all<UserDatabase>(
    `SELECT name, size_bytes AS sizeBytes, modified_at_ms AS modifiedAtMs
     FROM databases WHERE user_id = ? ORDER BY name`,
    userId,
  );
}

/** `null` if the user has no such database. */
export function readCollections(
  db: Database,
  userId: string,
  name: string,
  nowMs: number,
): Collection[] | null {
  return db.transaction(() => {
    const stored = findStoredDatabase(db, userId, name);
    if (!stored) return null;
    return withOpenDatabase(db, stored, nowMs, (database) =>
      database.collections().map((collection) => ({
        name: collection,
        recordCount: database.count(collection),
        records: database.query(collection, {
          limit: MAX_RECORDS_PER_COLLECTION,
        }),
      })),
    );
  });
}

function findStoredDatabase(
  db: Database,
  userId: string,
  name: string,
): StoredDatabase | null {
  return db.get<StoredDatabase>(
    "SELECT id, size_bytes AS sizeBytes FROM databases WHERE user_id = ? AND name = ?",
    userId,
    name,
  );
}

/** Open only while it's used, within the caller's transaction. */
function withOpenDatabase<Result>(
  db: Database,
  stored: StoredDatabase,
  nowMs: number,
  act: (database: Db) => Result,
): Result {
  const database = openFile(openDatabaseFile(db, stored, nowMs));
  try {
    return act(database);
  } finally {
    database.close();
  }
}
