import { open } from "@byearlybird/starling-db/node";
import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import type { UserDatabases } from "./store";

const EXTENSION = ".starling";
const MAX_RECORDS_PER_COLLECTION = 100;

/**
 * Each user has a directory, named by their ID, with a file for each of their databases. A file is
 * open only while it's used, so there's nothing to close when the server stops.
 */
export function createUserDatabases(usersDir: string): UserDatabases {
  const userDirFor = (userId: string) => path.join(usersDir, userId);
  const pathFor = (userId: string, name: string) =>
    path.join(userDirFor(userId), name + EXTENSION);

  const list: UserDatabases["list"] = (userId) => {
    const userDir = userDirFor(userId);
    // A user who has never synced has no directory.
    if (!statSync(userDir, { throwIfNoEntry: false })) return [];
    return readdirSync(userDir)
      .filter((fileName) => fileName.endsWith(EXTENSION))
      .map((fileName) => path.basename(fileName, EXTENSION))
      .sort()
      .map((name) => {
        const { size, mtimeMs } = statSync(pathFor(userId, name));
        return { name, sizeBytes: size, modifiedAtMs: mtimeMs };
      });
  };

  return {
    list,

    answerSync(userId, name, request) {
      mkdirSync(userDirFor(userId), { recursive: true });
      const db = open(pathFor(userId, name));
      try {
        return db.answerSync(request);
      } finally {
        db.close();
      }
    },

    read(userId, name) {
      // Opening a missing one would create it, and any other name could lead out of the directory.
      const isListed = list(userId).some((database) => database.name === name);
      if (!isListed) return null;

      const db = open(pathFor(userId, name));
      try {
        return db.collections().map((collection) => ({
          name: collection,
          recordCount: db.count(collection),
          records: db.query(collection, { limit: MAX_RECORDS_PER_COLLECTION }),
        }));
      } finally {
        db.close();
      }
    },

    deleteAll(userId) {
      rmSync(userDirFor(userId), { recursive: true, force: true });
    },
  };
}
