import { exports } from "cloudflare:workers";
import type { SyncResult } from "../api/synced-database";
import type { UserDatabases } from "../api/user-databases";
import type { SyncedDatabase } from "./synced-database";

/** Each database is in a Durable Object of its own. */
export const userDatabases: UserDatabases = {
  async answerSync(userId, name, request) {
    const result = await findSyncedDatabase(userId, name).answerSync(request);
    // Crossing between objects turns a reply's tuples into arrays, but only in the types.
    return result as SyncResult;
  },
  readDetails: async (userId, name) =>
    findSyncedDatabase(userId, name).readDetails(),
  readCollections: async (userId, name) =>
    findSyncedDatabase(userId, name).readCollections(),
  delete: async (userId, name) => findSyncedDatabase(userId, name).delete(),
};

export function findSyncedDatabase(
  userId: string,
  name: string,
): DurableObjectStub<SyncedDatabase> {
  return exports.SyncedDatabase.getByName(`${userId}/${name}`);
}
