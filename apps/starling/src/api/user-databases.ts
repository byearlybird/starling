import type { SyncRequest } from "@byearlybird/starling-db";
import type { Collection, UserDatabase } from "@starling/contract";
import { findSignedInUser } from "./bearer-token";
import type { Database } from "./database";
import type { SyncResult } from "./synced-database";

export type DatabaseDetails = Pick<UserDatabase, "sizeBytes" | "modifiedAtMs">;

/** Every user's StarlingDB databases, as a host keeps them. */
export type UserDatabases = {
  /** The first sync makes the database. One that fails changes nothing. */
  answerSync(
    userId: string,
    name: string,
    request: SyncRequest,
  ): Promise<SyncResult>;
  /** `null` if nothing was ever synced to it. */
  readDetails(userId: string, name: string): Promise<DatabaseDetails | null>;
  /** `null` if nothing was ever synced to it. */
  readCollections(userId: string, name: string): Promise<Collection[] | null>;
  /** For good: a sync that was on its way when the user was deleted mustn't bring the data back. */
  delete(userId: string, name: string): Promise<void>;
};

/**
 * Returns the ID of the token's user, or null if the token is no good. Keeps the database's name
 * before it has any data, so that deleting the user can't miss it.
 */
export function authorizeSync(
  db: Database,
  token: string,
  databaseName: string,
): string | null {
  const user = findSignedInUser(db, token);
  if (!user) return null;
  db.query(
    "INSERT INTO databases (user_id, name) VALUES (?, ?) ON CONFLICT DO NOTHING",
    user.id,
    databaseName,
  );
  return user.id;
}

export async function listUserDatabases(
  db: Database,
  userDatabases: UserDatabases,
  userId: string,
): Promise<UserDatabase[]> {
  const names = db.query<{ name: string }>(
    "SELECT name FROM databases WHERE user_id = ? ORDER BY name",
    userId,
  );
  const databases = await Promise.all(
    names.map(async ({ name }) => {
      const details = await userDatabases.readDetails(userId, name);
      // None if its first sync failed, or is still on its way.
      return details && { name, ...details };
    }),
  );
  return databases.filter((database) => database !== null);
}

/** Deletes those whose user is gone. Returns false if any couldn't be, and has to be tried again. */
export async function deleteLeftDatabases(
  db: Database,
  userDatabases: UserDatabases,
): Promise<boolean> {
  const left = db.query<{ userId: string; name: string }>(
    "SELECT user_id AS userId, name FROM databases WHERE user_id NOT IN (SELECT id FROM users)",
  );
  const results = await Promise.allSettled(
    left.map(async ({ userId, name }) => {
      await userDatabases.delete(userId, name);
      db.query(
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
