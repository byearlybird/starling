import type { Db } from "@byearlybird/starling-db";
import { open } from "@byearlybird/starling-db/node";
import {
  existsSync,
  mkdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import {
  readCollections,
  toInvalidRequest,
  type SyncedDatabase,
} from "../api/synced-database";

/**
 * Keeps a database in a file. Its user's ID and its name become the path, so only pass the ID of a
 * user who exists, and a name that the sync contract accepts.
 */
export function openSyncedDatabase(
  directory: string,
  userId: string,
  name: string,
): SyncedDatabase {
  const file = path.join(directory, userId, `${name}.starling`);
  /** An empty file that outlasts the database. */
  const deletedMark = path.join(directory, userId, `${name}.deleted`);

  function withOpenDatabase<Result>(act: (open: Db) => Result): Result {
    const db = open(file);
    try {
      return act(db);
    } finally {
      db.close();
    }
  }

  return {
    async answerSync(request) {
      if (existsSync(deletedMark)) return { kind: "deleted" };
      mkdirSync(path.dirname(file), { recursive: true });
      try {
        const reply = withOpenDatabase((open) => open.answerSync(request));
        return { kind: "synced", reply };
      } catch (error) {
        return toInvalidRequest(error);
      }
    },

    async readDetails() {
      const stats = statSync(file, { throwIfNoEntry: false });
      if (!stats) return null;
      return { sizeBytes: stats.size, modifiedAtMs: stats.mtimeMs };
    },

    async readCollections() {
      // Opening a missing file would create it.
      return existsSync(file) ? withOpenDatabase(readCollections) : null;
    },

    async delete() {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(deletedMark, "");
      rmSync(file, { force: true });
    },
  };
}
