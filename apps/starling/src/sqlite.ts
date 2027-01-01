import { mkdirSync } from "node:fs";
import path from "node:path";
import { openDatabase } from "./api/database";
import type { Store } from "./api/store";
import { createUserDatabases } from "./api/user-databases";

export type SqliteOptions = {
  /** A directory, made if missing. */
  path: string;
};

export function sqlite({ path: dataDir }: SqliteOptions): Store {
  mkdirSync(dataDir, { recursive: true });
  const db = openDatabase(path.join(dataDir, "sync.sqlite"));
  return {
    db,
    userDatabases: createUserDatabases(path.join(dataDir, "users")),
    close: () => db.close(),
  };
}
