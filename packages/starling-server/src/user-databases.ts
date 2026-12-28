import type { SyncReply, SyncRequest } from "@byearlybird/starling-db";
import { Db, diskFile } from "@byearlybird/starling-db/node";
import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import type { Collection, UserDatabase } from "@starling/contract";

// Each user has a directory, named by their ID, with a file for each of their databases. IDs and
// names become paths here, so only pass the ID of a user who exists, and a name that
// the sync contract accepts.

const EXTENSION = ".starling";
const MAX_RECORDS_PER_COLLECTION = 100;

/** The first sync makes the file. It's open only while answering, so there's nothing to close when the server stops. */
export function answerSync(
  usersDir: string,
  userId: string,
  name: string,
  request: SyncRequest,
): SyncReply {
  mkdirSync(path.join(usersDir, userId), { recursive: true });
  const db = new Db(diskFile(databasePath(usersDir, userId, name)));
  try {
    return db.answerSync(request);
  } finally {
    db.close();
  }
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
