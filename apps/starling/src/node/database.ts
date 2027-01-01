import { DatabaseSync } from "node:sqlite";
import { CREATE_TABLES, type Database } from "../api/database";

/** `onAlarm` is called at the times given to `setAlarm`, unless Starling stops first. */
export function openDatabase(path: string, onAlarm: () => void): Database {
  const sqlite = new DatabaseSync(path, { enableForeignKeyConstraints: true });
  sqlite.exec("PRAGMA journal_mode = WAL");
  sqlite.exec(CREATE_TABLES);
  return {
    sql: {
      exec<Row>(query: string, ...parameters: (string | number | null)[]) {
        const rows = sqlite.prepare(query).all(...parameters) as Row[];
        return { toArray: () => rows };
      },
    },

    transactionSync(act) {
      sqlite.exec("BEGIN IMMEDIATE");
      try {
        const result = act();
        sqlite.exec("COMMIT");
        return result;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },

    async setAlarm(atMs) {
      setTimeout(onAlarm, Math.max(0, atMs - Date.now()));
    },
  };
}
