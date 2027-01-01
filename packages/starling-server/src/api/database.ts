import { Database as BunDatabase } from "bun:sqlite";
import type { Database, SqlValue } from "./store";

export function openDatabase(path: string): Database & { close: () => void } {
  const db = new BunDatabase(path, { create: true, strict: true });
  db.run("PRAGMA journal_mode = WAL");
  // WAL's default, NORMAL, can lose the last commits to a power failure, after a sync was answered.
  db.run("PRAGMA synchronous = FULL");
  // Off by default in SQLite. Deleting a user relies on it to revoke their tokens and delete their
  // databases.
  db.run("PRAGMA foreign_keys = ON");
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      auth_key_hash TEXT NOT NULL,
      wrapped_key TEXT NOT NULL,
      recovery_wrapped_key TEXT NOT NULL,
      created_at_ms INTEGER NOT NULL
    ) STRICT
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS tokens (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      expires_at_ms INTEGER NOT NULL
    ) STRICT
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS resets (
      user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
      secret_hash TEXT NOT NULL UNIQUE,
      expires_at_ms INTEGER NOT NULL
    ) STRICT
  `);
  db.run("CREATE INDEX IF NOT EXISTS tokens_user_id ON tokens (user_id)");
  db.run(`
    CREATE TABLE IF NOT EXISTS databases (
      id INTEGER PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      modified_at_ms INTEGER NOT NULL,
      UNIQUE (user_id, name)
    ) STRICT
  `);
  // Each database is a StarlingDB file, cut into chunks by `openDatabaseFile`.
  db.run(`
    CREATE TABLE IF NOT EXISTS database_chunks (
      database_id INTEGER NOT NULL REFERENCES databases (id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      bytes BLOB NOT NULL,
      PRIMARY KEY (database_id, position)
    ) STRICT
  `);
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
