import type {
  DurableObjectStorage,
  SqlStorage,
} from "@cloudflare/workers-types";

/** A Durable Object's SQLite database. It turns foreign keys on, which deleting a user relies on. */
export type Database = Pick<DurableObjectStorage, "sql" | "transactionSync">;

export function createTables(sql: SqlStorage): void {
  sql.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      auth_key_hash TEXT NOT NULL,
      wrapped_key TEXT NOT NULL,
      recovery_wrapped_key TEXT NOT NULL,
      created_at_ms INTEGER NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS tokens (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      expires_at_ms INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS tokens_user_id ON tokens (user_id);

    CREATE TABLE IF NOT EXISTS resets (
      user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
      secret_hash TEXT NOT NULL UNIQUE,
      expires_at_ms INTEGER NOT NULL
    ) STRICT;

    -- Each is the file of a StarlingDB database, whose bytes are in database_chunks.
    CREATE TABLE IF NOT EXISTS databases (
      id INTEGER PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      modified_at_ms INTEGER NOT NULL,
      UNIQUE (user_id, name)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS database_chunks (
      database_id INTEGER NOT NULL REFERENCES databases (id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      bytes BLOB NOT NULL,
      PRIMARY KEY (database_id, position)
    ) STRICT, WITHOUT ROWID;
  `);
}
