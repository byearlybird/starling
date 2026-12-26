import { Database } from "bun:sqlite";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Credentials, NewCredentials, Session, User } from "@sync/contract";

export const TOKEN_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

const USER_COLUMNS =
  "users.id, users.email, users.created_at_ms AS createdAtMs";

export function openDatabase(path: string): Database {
  const db = new Database(path, { create: true, strict: true });
  db.run("PRAGMA journal_mode = WAL");
  // Off by default in SQLite. Deleting a user relies on it to revoke their tokens.
  db.run("PRAGMA foreign_keys = ON");
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      auth_key_hash TEXT NOT NULL,
      wrapped_key TEXT NOT NULL,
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
  db.run("CREATE INDEX IF NOT EXISTS tokens_user_id ON tokens (user_id)");
  return db;
}

/** Returns null if the email is taken. */
export async function createUser(
  db: Database,
  { email, authKey, wrappedKey }: NewCredentials,
  nowMs: number,
): Promise<User | null> {
  const user: User = { id: randomUUID(), email, createdAtMs: nowMs };
  const authKeyHash = await Bun.password.hash(authKey);
  const { changes } = db
    .query(
      "INSERT INTO users (id, email, auth_key_hash, wrapped_key, created_at_ms) VALUES (?, ?, ?, ?, ?) ON CONFLICT (email) DO NOTHING",
    )
    .run(user.id, user.email, authKeyHash, wrappedKey, user.createdAtMs);
  return changes === 1 ? user : null;
}

export function listUsers(db: Database): User[] {
  return db
    .query<User, []>(
      `SELECT ${USER_COLUMNS} FROM users ORDER BY created_at_ms DESC`,
    )
    .all();
}

export function findUser(db: Database, userId: string): User | null {
  return db
    .query<User, [string]>(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`)
    .get(userId);
}

/** Also revokes the user's tokens. */
export function deleteUser(db: Database, userId: string): void {
  db.query("DELETE FROM users WHERE id = ?").run(userId);
}

export async function findUserByCredentials(
  db: Database,
  { email, authKey }: Credentials,
): Promise<Pick<Session, "user" | "wrappedKey"> | null> {
  const row = db
    .query<User & { authKeyHash: string; wrappedKey: string }, [string]>(
      `SELECT ${USER_COLUMNS}, auth_key_hash AS authKeyHash, wrapped_key AS wrappedKey FROM users WHERE email = ?`,
    )
    .get(email);
  if (!row) {
    // Take as long as a wrong password would, so timing doesn't reveal which emails exist.
    await Bun.password.hash(authKey);
    return null;
  }

  const { authKeyHash, wrappedKey, ...user } = row;
  const isRightKey = await Bun.password.verify(authKey, authKeyHash);
  return isRightKey ? { user, wrappedKey } : null;
}

/** Only the hash is stored, so a leaked database doesn't leak usable tokens. */
export function issueToken(
  db: Database,
  userId: string,
  nowMs: number,
): Pick<Session, "token" | "expiresAtMs"> {
  db.query("DELETE FROM tokens WHERE expires_at_ms <= ?").run(nowMs);

  const token = randomBytes(32).toString("base64url");
  const expiresAtMs = nowMs + TOKEN_DURATION_MS;
  db.query(
    "INSERT INTO tokens (token_hash, user_id, expires_at_ms) VALUES (?, ?, ?)",
  ).run(hashToken(token), userId, expiresAtMs);
  return { token, expiresAtMs };
}

export function findUserByToken(
  db: Database,
  token: string,
  nowMs: number,
): User | null {
  return db
    .query<User, [string, number]>(
      `SELECT ${USER_COLUMNS} FROM tokens JOIN users ON users.id = tokens.user_id
       WHERE tokens.token_hash = ? AND tokens.expires_at_ms > ?`,
    )
    .get(hashToken(token), nowMs);
}

export function revokeToken(db: Database, token: string): void {
  db.query("DELETE FROM tokens WHERE token_hash = ?").run(hashToken(token));
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
