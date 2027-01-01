import { mkdirSync } from "node:fs";
import path from "node:path";
import type { ServerRequest } from "srvx";
import { createAccountsApi, createSyncApi, isSyncRequest } from "../api/api";
import type { Database } from "../api/database";
import type { FindSyncedDatabase } from "../api/synced-database";
import { authorizeSync, onAlarm } from "../api/user-databases";
import type { Settings } from "../settings";
import { openDatabase } from "./database";
import { openSyncedDatabase } from "./synced-database";

/** Keeps everything in `directory`, which only one process may use at a time. */
export function openStarling(
  settings: Settings,
  directory: string,
): {
  db: Database;
  findSyncedDatabase: FindSyncedDatabase;
  answer: (req: Request) => Promise<Response>;
} {
  const usersDirectory = path.join(directory, "users");
  mkdirSync(usersDirectory, { recursive: true });
  const findSyncedDatabase: FindSyncedDatabase = (userId, name) =>
    openSyncedDatabase(usersDirectory, userId, name);
  const db = openDatabase(
    path.join(directory, "accounts.sqlite"),
    () => void onAlarm(db, findSyncedDatabase),
  );
  // Starling may have stopped before the last alarm.
  void db.setAlarm(Date.now());

  const answerAccounts = createAccountsApi({
    ...settings,
    db,
    findSyncedDatabase,
    readClientAddress: (req) => (req as ServerRequest).ip,
  });
  const answerSync = createSyncApi({
    allowedOrigins: settings.allowedOrigins,
    findSyncedDatabase,
    authorizeSync: async (token, name) => authorizeSync(db, token, name),
  });
  return {
    db,
    findSyncedDatabase,
    answer: (req) =>
      isSyncRequest(req) ? answerSync(req) : answerAccounts(req),
  };
}
