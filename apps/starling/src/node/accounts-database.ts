import { DatabaseSync } from "node:sqlite";
import type { Database } from "../api/database";

export function openDatabase(path: string): Database {
  const sqlite = new DatabaseSync(path, { enableForeignKeyConstraints: true });
  sqlite.exec("PRAGMA journal_mode = WAL");
  return {
    query: <Row>(
      statement: string,
      ...parameters: (string | number | null)[]
    ) => sqlite.prepare(statement).all(...parameters) as Row[],

    transaction(act) {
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
  };
}
