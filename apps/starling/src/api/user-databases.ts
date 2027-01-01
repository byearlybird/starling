import type { UserDatabase } from "@starling/contract";
import { findSignedInUser } from "./bearer-token";
import type { Database } from "./database";
import type { FindSyncedDatabase } from "./synced-database";

const MINUTE_MS = 60 * 1000;

/**
 * Returns the ID of the token's user, or null if the token is no good. Keeps the database's name
 * before it has any data, so that deleting the user can't miss it.
 */
export function authorizeSync(
  db: Database,
  token: string,
  name: string,
): string | null {
  const user = findSignedInUser(db, token);
  if (!user) return null;
  db.sql.exec(
    "INSERT INTO databases (user_id, name) VALUES (?, ?) ON CONFLICT DO NOTHING",
    user.id,
    name,
  );
  return user.id;
}

export async function listUserDatabases(
  db: Database,
  findSyncedDatabase: FindSyncedDatabase,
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

/** Deleting a user sets the alarm. It deletes their databases, and tries again if any couldn't be. */
export async function onAlarm(
  db: Database,
  findSyncedDatabase: FindSyncedDatabase,
): Promise<void> {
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
  // Not by throwing, as Cloudflare would then give up after six more tries.
  if (failures.length > 0) await db.setAlarm(Date.now() + MINUTE_MS);
}
