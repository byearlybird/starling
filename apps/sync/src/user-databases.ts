import { Db, diskFile } from "@starlingdb/core/node";
import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import type { Collection, UserDatabase } from "@sync/contract";

// Each user has a directory, named by their ID, with a file for each of their databases. IDs and
// names become paths here, so only pass the ID of a user who exists, and a name that
// `isDatabaseName` accepts.

const EXTENSION = ".starling";
const MAX_RECORDS_PER_COLLECTION = 100;

/** Lowercase only, as some file systems would keep `Notes` and `notes` in one file. */
export function isDatabaseName(name: string): boolean {
  return /^[a-z0-9_-]{1,64}$/.test(name);
}

/**
 * The file is made by the first sync. It's open only while answering, which is synchronous, so
 * requests can't collide over it and there is nothing to close when the server stops.
 */
export function openUserDatabase(
  usersDir: string,
  userId: string,
  name: string,
): Pick<Db, "answerSync"> {
  const userDir = path.join(usersDir, userId);
  // Not in `answerSync`, where it could bring back the directory of a user deleted since.
  mkdirSync(userDir, { recursive: true });
  return {
    answerSync(request) {
      const db = new Db(diskFile(databasePath(usersDir, userId, name)));
      try {
        return db.answerSync(request);
      } finally {
        db.close();
      }
    },
  };
}

export function listUserDatabases(
  usersDir: string,
  userId: string,
): UserDatabase[] {
  const userDir = path.join(usersDir, userId);
  // A user who has never synced has no directory.
  if (!statSync(userDir, { throwIfNoEntry: false })) return [];
  return readdirSync(userDir)
    .filter((fileName) => fileName.endsWith(EXTENSION))
    .map((fileName) => path.basename(fileName, EXTENSION))
    .sort()
    .map((name) => {
      const { size, mtimeMs } = statSync(databasePath(usersDir, userId, name));
      return { name, sizeBytes: size, modifiedAtMs: mtimeMs };
    });
}

/** `null` if the user has no such database. */
export function readUserDatabase(
  usersDir: string,
  userId: string,
  name: string,
): Collection[] | null {
  // Opening a missing one would create it, and any other name could lead out of the directory.
  const isListed = listUserDatabases(usersDir, userId).some(
    (database) => database.name === name,
  );
  if (!isListed) return null;

  const db = new Db(diskFile(databasePath(usersDir, userId, name)));
  try {
    return db.collections().map((collection) => ({
      name: collection,
      recordCount: db.count(collection),
      records: db.query(collection, { limit: MAX_RECORDS_PER_COLLECTION }),
    }));
  } finally {
    db.close();
  }
}

export function deleteUserDatabases(usersDir: string, userId: string): void {
  rmSync(path.join(usersDir, userId), { recursive: true, force: true });
}

function databasePath(usersDir: string, userId: string, name: string): string {
  return path.join(usersDir, userId, name + EXTENSION);
}
