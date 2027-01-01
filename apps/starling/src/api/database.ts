/**
 * The accounts' SQLite database, and an alarm. A Durable Object's storage is one as it is, and
 * another host would imitate it. Foreign keys are on, which deleting a user relies on.
 */
export type Database = {
  sql: {
    exec<Row extends Record<string, string | number | null>>(
      query: string,
      ...parameters: (string | number | null)[]
    ): { toArray(): Row[] };
  };
  transactionSync<Result>(act: () => Result): Result;
  /** Has the host call `onAlarm` at this time. */
  setAlarm(atMs: number): Promise<void>;
};

export const CREATE_TABLES = `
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

  -- Each one's data is in its own SyncedDatabase. A deleted user's stay listed until that's gone.
  CREATE TABLE IF NOT EXISTS databases (
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    PRIMARY KEY (user_id, name)
  ) STRICT, WITHOUT ROWID;

  CREATE TABLE IF NOT EXISTS secrets (
    name TEXT PRIMARY KEY,
    value TEXT NOT NULL
  ) STRICT;
`;
