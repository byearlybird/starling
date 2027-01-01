import type { UserDatabase } from "@starling/contract";
import { exports } from "cloudflare:workers";
import type { SyncedDatabase } from "../synced-database";
import type { Database } from "./database";

export function findSyncedDatabase(
  userId: string,
  name: string,
): DurableObjectStub<SyncedDatabase> {
  return exports.SyncedDatabase.getByName(`${userId}/${name}`);
}

export function addUserDatabase(
  db: Database,
  userId: string,
  name: string,
): void {
  db.sql.exec(
    "INSERT INTO databases (user_id, name) VALUES (?, ?) ON CONFLICT DO NOTHING",
    userId,
    name,
  );
}

export async function listUserDatabases(
  db: Database,
  userId: string,
): Promise<UserDatabase[]> {
  const names = db.sql
    .exec<{ name: string }>(
      "SELECT name FROM databases WHERE user_id = ? ORDER BY name",
      userId,
    )
    .toArray();
  const databases = await Promise.all(
    names.map(async ({ name }) => {
      const details = await findSyncedDatabase(userId, name).readDetails();
      // None if its first sync failed, or is still on its way.
      return details && { name, ...details };
    }),
  );
  return databases.filter((database) => database !== null);
}

/** Deletes those whose user is gone. Returns false if any couldn't be, and has to be tried again. */
export async function deleteLeftDatabases(db: Database): Promise<boolean> {
  const left = db.sql
    .exec<{ userId: string; name: string }>(
      "SELECT user_id AS userId, name FROM databases WHERE user_id NOT IN (SELECT id FROM users)",
    )
    .toArray();
  const results = await Promise.allSettled(
    left.map(async ({ userId, name }) => {
      await findSyncedDatabase(userId, name).delete();
      db.sql.exec(
        "DELETE FROM databases WHERE user_id = ? AND name = ?",
        userId,
        name,
      );
    }),
  );
  const failures = results.filter((result) => result.status === "rejected");
  for (const { reason } of failures) console.error(reason);
  return failures.length === 0;
}
