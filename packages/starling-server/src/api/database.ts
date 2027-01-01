import { Database as BunDatabase } from "bun:sqlite";
import type { Database, SqlValue } from "./store";
import { CREATE_TABLES } from "./tables";

export function openDatabase(path: string): Database & { close: () => void } {
  const db = new BunDatabase(path, { create: true, strict: true });
  db.run("PRAGMA journal_mode = WAL");
  // Off by default in SQLite. Deleting a user relies on it to revoke their tokens.
  db.run("PRAGMA foreign_keys = ON");
  db.run(CREATE_TABLES);
  return {
    get: <Row>(sql: string, ...params: SqlValue[]) =>
      db.query<Row, SqlValue[]>(sql).get(...params),
    all: <Row>(sql: string, ...params: SqlValue[]) =>
      db.query<Row, SqlValue[]>(sql).all(...params),
    run: (sql, ...params) => db.query(sql).run(...params),
    transaction: (act) => db.transaction(act)(),
    close: () => db.close(),
  };
}
