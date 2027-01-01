import { mkdirSync } from "node:fs";
import path from "node:path";
import { openDatabase } from "./api/database";
import type { Store } from "./api/store";
import { createUserDatabases } from "./api/user-databases";

export type SqliteOptions = {
  /** The directory that holds the accounts and every user's databases. Made if missing. */
  path: string;
};

/** Keeps everything in SQLite files on this machine's disk. */
export function sqlite({ path: dataDir }: SqliteOptions): Store {
  mkdirSync(dataDir, { recursive: true });
  const db = openDatabase(path.join(dataDir, "sync.sqlite"));
  return {
    db,
    userDatabases: createUserDatabases(path.join(dataDir, "users")),
    close: () => db.close(),
  };
}
