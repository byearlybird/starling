import { Database as BunDatabase } from "bun:sqlite";

/** Only what the queries use, so that another runtime's SQLite could stand in. */
export type Database = Pick<BunDatabase, "query" | "transaction" | "close">;

export function openDatabase(path: string): Database {
  const db = new BunDatabase(path, { create: true, strict: true });
  db.run("PRAGMA journal_mode = WAL");
  // Off by default in SQLite. Deleting a user relies on it to revoke their tokens.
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
  return db;
}
