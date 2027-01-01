/**
 * The accounts' SQLite database, as a host provides it. Foreign keys are on, which deleting a user
 * relies on.
 */
export type Database = {
  /** Runs one statement and returns its rows, if it has any. */
  query<Row extends Record<string, SqlValue>>(
    statement: string,
    ...parameters: SqlValue[]
  ): Row[];
  /** Undoes everything `act` did if it throws. */
  transaction<Result>(act: () => Result): Result;
};

type SqlValue = string | number | null;

const TABLES = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    auth_key_hash TEXT NOT NULL,
    wrapped_key TEXT NOT NULL,
    recovery_wrapped_key TEXT NOT NULL,
    created_at_ms INTEGER NOT NULL
  ) STRICT`,

  `CREATE TABLE IF NOT EXISTS tokens (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    expires_at_ms INTEGER NOT NULL
  ) STRICT`,
  "CREATE INDEX IF NOT EXISTS tokens_user_id ON tokens (user_id)",

  `CREATE TABLE IF NOT EXISTS resets (
    user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    secret_hash TEXT NOT NULL UNIQUE,
    expires_at_ms INTEGER NOT NULL
  ) STRICT`,

  // Each one's data is in the host's `UserDatabases`. A deleted user's stay listed until that's gone.
  `CREATE TABLE IF NOT EXISTS databases (
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    PRIMARY KEY (user_id, name)
  ) STRICT, WITHOUT ROWID`,

  `CREATE TABLE IF NOT EXISTS secrets (
    name TEXT PRIMARY KEY,
    value TEXT NOT NULL
  ) STRICT`,
];

export function createTables(db: Database): void {
  for (const table of TABLES) db.query(table);
}
