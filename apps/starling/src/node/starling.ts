import { mkdirSync } from "node:fs";
import path from "node:path";
import {
  createAccountsApi,
  createSyncApi,
  isSyncRequest,
  type AccountsApi,
} from "../api/api";
import { createTables, type Database } from "../api/database";
import {
  authorizeSync,
  deleteLeftDatabases,
  type UserDatabases,
} from "../api/user-databases";
import type { Settings } from "../settings";
import { openDatabase } from "./accounts-database";
import { openUserDatabases } from "./user-databases";

const MINUTE_MS = 60 * 1000;

type Starling = {
  answer: AccountsApi;
  db: Database;
  userDatabases: UserDatabases;
};

/** Keeps everything in `dataDirectory`, which no other Starling may use at the same time. */
export function openStarling(
  settings: Settings,
  dataDirectory: string,
): Starling {
  mkdirSync(dataDirectory, { recursive: true });
  const db = openDatabase(path.join(dataDirectory, "accounts.sqlite"));
  createTables(db);
  const userDatabases = openUserDatabases(path.join(dataDirectory, "users"));

  function deleteLeftDatabasesSoon(): void {
    void deleteLeftDatabases(db, userDatabases).then((isDone) => {
      if (!isDone) setTimeout(deleteLeftDatabasesSoon, MINUTE_MS).unref();
    });
  }
  // Starling may have stopped before it was done.
  deleteLeftDatabasesSoon();

  const answerAccounts = createAccountsApi({
    ...settings,
    db,
    userDatabases,
    deleteLeftDatabasesSoon,
  });
  const answerSync = createSyncApi({
    allowedOrigins: settings.allowedOrigins,
    userDatabases,
    authorizeSync: async (token, name) => authorizeSync(db, token, name),
  });
  return {
    answer: (req, clientAddress) =>
      isSyncRequest(req) ? answerSync(req) : answerAccounts(req, clientAddress),
    db,
    userDatabases,
  };
}
