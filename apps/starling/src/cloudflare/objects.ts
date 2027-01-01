import { exports } from "cloudflare:workers";
import type { SyncedDatabase } from "../api/synced-database";
import type { Accounts } from "./accounts";

export function findAccounts(): DurableObjectStub<Accounts> {
  return exports.Accounts.getByName("accounts");
}

export function findSyncedDatabase(
  userId: string,
  name: string,
): SyncedDatabase {
  const database = exports.SyncedDatabase.getByName(`${userId}/${name}`);
  // Crossing between objects turns a reply's tuples into arrays, but only in the types.
  return database as SyncedDatabase;
}
