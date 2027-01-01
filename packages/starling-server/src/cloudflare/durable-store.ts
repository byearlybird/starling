import type { DurableObjectStorage } from "@cloudflare/workers-types";
import type { Database, SqlValue, Store, UserDatabases } from "../api/store";
import { CREATE_TABLES } from "../api/tables";
import { findDatabase } from "./objects";

const MINUTE_MS = 60 * 1000;

const CREATE_DATABASES_TABLE = `
  CREATE TABLE IF NOT EXISTS databases (
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    PRIMARY KEY (user_id, name)
  ) STRICT, WITHOUT ROWID;
`;

/**
 * Keeps the accounts in this object, and each user's databases in objects of their own. The object's
 * alarm has to call `deleteLeftDatabases`.
 */
export function createDurableStore(storage: DurableObjectStorage): Store {
  storage.sql.exec(CREATE_TABLES + CREATE_DATABASES_TABLE);
  return {
    db: openDatabase(storage),
    userDatabases: createUserDatabases(storage),
    close: () => {},
  };
}

function openDatabase(storage: DurableObjectStorage): Database {
  const { sql } = storage;
  const all = <Row>(query: string, ...params: SqlValue[]) =>
    sql.exec(query, ...params).toArray() as Row[];
  return {
    all,
    get: <Row>(query: string, ...params: SqlValue[]) =>
      all<Row>(query, ...params)[0] ?? null,
    run(query, ...params) {
      sql.exec(query, ...params);
      // Not the cursor's `rowsWritten`, which counts indexes too.
      return sql.exec<{ changes: number }>("SELECT changes() AS changes").one();
    },
    transaction: (act) => storage.transactionSync(act),
  };
}

function createUserDatabases(storage: DurableObjectStorage): UserDatabases {
  const { sql } = storage;
  const listNames = (userId: string) =>
    sql
      .exec<{ name: string }>(
        "SELECT name FROM databases WHERE user_id = ? ORDER BY name",
        userId,
      )
      .toArray()
      .map(({ name }) => name);

  return {
    answerSync(userId, name, request) {
      // Before it has any data, so that deleting the user can't miss it.
      sql.exec(
        "INSERT INTO databases (user_id, name) VALUES (?, ?) ON CONFLICT DO NOTHING",
        userId,
        name,
      );
      return findDatabase(userId, name).answerSync(request);
    },

    async list(userId) {
      const databases = await Promise.all(
        listNames(userId).map(async (name) => {
          const details = await findDatabase(userId, name).readDetails();
          // None if its first sync failed, or is still on its way.
          return details && { name, ...details };
        }),
      );
      return databases.filter((database) => database !== null);
    },

    async read(userId, name) {
      if (!listNames(userId).includes(name)) return null;
      return findDatabase(userId, name).readCollections();
    },

    deleteAll() {
      void storage.setAlarm(Date.now());
    },
  };
}

/** Deletes the databases of users who are gone, and sets the alarm to try again if any is left. */
export async function deleteLeftDatabases(
  storage: DurableObjectStorage,
): Promise<void> {
  const { sql } = storage;
  const left = sql
    .exec<{ userId: string; name: string }>(
      "SELECT user_id AS userId, name FROM databases WHERE user_id NOT IN (SELECT id FROM users)",
    )
    .toArray();
  const results = await Promise.allSettled(
    left.map(async ({ userId, name }) => {
      await findDatabase(userId, name).delete();
      sql.exec(
        "DELETE FROM databases WHERE user_id = ? AND name = ?",
        userId,
        name,
      );
    }),
  );
  const failures = results.filter((result) => result.status === "rejected");
  for (const { reason } of failures) console.error(reason);
  // Not by throwing, as Cloudflare would then give up after six more tries.
  if (failures.length > 0) await storage.setAlarm(Date.now() + MINUTE_MS);
}
