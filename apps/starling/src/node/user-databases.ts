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
import { answerOrRefuse, readCollections } from "../api/synced-database";
import type { UserDatabases } from "../api/user-databases";

/**
 * Each user has a directory, with a file for each of their databases. IDs and names become paths
 * here, so only pass the ID of a user who exists, and a name that the sync contract accepts.
 */
export function openUserDatabases(directory: string): UserDatabases {
  const pathOf = (userId: string, name: string) =>
    path.join(directory, userId, `${name}.starling`);
  /** An empty file that stays, in place of a deleted database. */
  const deletedPathOf = (userId: string, name: string) =>
    path.join(directory, userId, `${name}.deleted`);

  return {
    async answerSync(userId, name, request) {
      if (existsSync(deletedPathOf(userId, name))) return { kind: "deleted" };
      mkdirSync(path.join(directory, userId), { recursive: true });
      return answerOrRefuse(() =>
        withOpenDatabase(pathOf(userId, name), (db) => db.answerSync(request)),
      );
    },

    async readDetails(userId, name) {
      const stats = statSync(pathOf(userId, name), { throwIfNoEntry: false });
      return stats
        ? { sizeBytes: stats.size, modifiedAtMs: stats.mtimeMs }
        : null;
    },

    async readCollections(userId, name) {
      const file = pathOf(userId, name);
      // Opening a missing one would create it.
      return existsSync(file) ? withOpenDatabase(file, readCollections) : null;
    },

    async delete(userId, name) {
      mkdirSync(path.join(directory, userId), { recursive: true });
      writeFileSync(deletedPathOf(userId, name), "");
      rmSync(pathOf(userId, name), { force: true });
    },
  };
}

/** Nothing else opens the file meanwhile, as `act` doesn't wait for anything. */
function withOpenDatabase<Result>(
  file: string,
  act: (db: Db) => Result,
): Result {
  const db = open(file);
  try {
    return act(db);
  } finally {
    db.close();
  }
}
