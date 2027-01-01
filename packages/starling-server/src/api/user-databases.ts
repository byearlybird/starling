import type { DbError } from "@byearlybird/starling-db";
import { open } from "@byearlybird/starling-db/node";
import type { UserDatabase } from "@starling/contract";
import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import type { UserDatabases } from "./store";

const EXTENSION = ".starling";
const MAX_RECORDS_PER_COLLECTION = 100;

/**
 * Each user has a directory, named by their ID, with a file for each database. A file is open only
 * while it's used, so a store has none to close.
 */
export function createUserDatabases(usersDir: string): UserDatabases {
  const userDirFor = (userId: string) => path.join(usersDir, userId);
  const pathFor = (userId: string, name: string) =>
    path.join(userDirFor(userId), name + EXTENSION);

  const list = (userId: string): UserDatabase[] => {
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
    list: async (userId) => list(userId),

    async answerSync(userId, name, request) {
      mkdirSync(userDirFor(userId), { recursive: true });
      const db = open(pathFor(userId, name));
      try {
        return { kind: "synced", reply: db.answerSync(request) };
      } catch (error) {
        const { code, message } = error as DbError;
        // Any other code is the server's fault.
        if (code === "invalid" || code === "version") {
          return { kind: "invalid-request", message };
        }
        throw error;
      } finally {
        db.close();
      }
    },

    async read(userId, name) {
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
