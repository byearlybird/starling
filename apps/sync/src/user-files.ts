import { Db, diskFile } from "@starlingdb/core/node";
import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import type { UserFile } from "@sync/contract";

// Each user has a directory, named by their ID, with a file for each of their databases. IDs and
// names become paths here, so only pass the ID of a user who exists, and a name that
// `isDatabaseName` accepts.

const EXTENSION = ".starling";

/** Lowercase only, as some file systems would keep `Notes` and `notes` in one file. */
export function isDatabaseName(name: string): boolean {
  return /^[a-z0-9_-]{1,64}$/.test(name);
}

type UserDatabase = Pick<Db, "answerSync">;

/**
 * The file is made by the first sync. It's open only while answering, which is synchronous, so
 * requests can't collide over it and there is nothing to close when the server stops.
 */
export function openUserDatabase(
  filesDir: string,
  userId: string,
  name: string,
): UserDatabase {
  const userDir = path.join(filesDir, userId);
  // Not in `answerSync`, where it could bring back the directory of a user deleted since.
  mkdirSync(userDir, { recursive: true });
  return {
    answerSync(request) {
      const db = new Db(diskFile(path.join(userDir, name + EXTENSION)));
      try {
        return db.answerSync(request);
      } finally {
        db.close();
      }
    },
  };
}

export function listUserFiles(filesDir: string, userId: string): UserFile[] {
  const userDir = path.join(filesDir, userId);
  // A user who has never synced has no directory.
  if (!statSync(userDir, { throwIfNoEntry: false })) return [];
  return readdirSync(userDir)
    .filter((name) => name.endsWith(EXTENSION))
    .sort()
    .map((name) => {
      const { size, mtimeMs } = statSync(path.join(userDir, name));
      return { name, sizeBytes: size, modifiedAtMs: mtimeMs };
    });
}

export function deleteUserFiles(filesDir: string, userId: string): void {
  rmSync(path.join(filesDir, userId), { recursive: true, force: true });
}
