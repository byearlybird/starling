import { createHash, randomBytes, randomUUID } from "node:crypto";
import type {
  AccountKeys,
  Credentials,
  CredentialsChange,
  NewCredentials,
  PasswordKeys,
  Reset,
  Session,
  User,
} from "@starling/contract";
import type { Database } from "./store";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Counts from the token's last use, give or take `RENEWAL_INTERVAL_MS`. */
export const TOKEN_DURATION_MS = 30 * DAY_MS;
/** A device syncs every few seconds, and most of those requests shouldn't write. */
const RENEWAL_INTERVAL_MS = DAY_MS;
export const RESET_DURATION_MS = 60 * 60 * 1000;

const USER_COLUMNS =
  "users.id, users.email, users.created_at_ms AS createdAtMs";

/** Returns null if the email is taken. */
export function createUser(
  db: Database,
  { email, authKey, wrappedKey, recoveryWrappedKey }: NewCredentials,
  nowMs: number,
): User | null {
  const user: User = { id: randomUUID(), email, createdAtMs: nowMs };
  const { changes } = db.run(
    `INSERT INTO users (id, email, auth_key_hash, wrapped_key, recovery_wrapped_key, created_at_ms)
     VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (email) DO NOTHING`,
    user.id,
    user.email,
    hashSecret(authKey),
    wrappedKey,
    recoveryWrappedKey,
    user.createdAtMs,
  );
  return changes === 1 ? user : null;
}

export function listUsers(db: Database): User[] {
  return db.all<User>(
    `SELECT ${USER_COLUMNS} FROM users ORDER BY created_at_ms DESC`,
  );
}

export function findUser(db: Database, userId: string): User | null {
  return db.get<User>(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`, userId);
}

/** Also revokes the user's tokens and any reset. */
export function deleteUser(db: Database, userId: string): void {
  db.run("DELETE FROM users WHERE id = ?", userId);
}

/** Returns null if the email or key is wrong. */
export function startSession(
  db: Database,
  credentials: Credentials,
  nowMs: number,
): Session | null {
  const verified = verifyCredentials(db, credentials);
  return (
    verified && { ...verified, ...issueToken(db, verified.user.id, nowMs) }
  );
}

type CredentialsChangeResult =
  | { kind: "changed"; session: Session }
  | { kind: "wrong-credentials" }
  | { kind: "email-taken" };

/** Also revokes the user's other tokens and any reset. */
export function changeCredentials(
  db: Database,
  { current, next }: CredentialsChange,
  nowMs: number,
): CredentialsChangeResult {
  const verified = verifyCredentials(db, current);
  if (!verified) return { kind: "wrong-credentials" };
  const { user } = verified;

  return db.transaction((): CredentialsChangeResult => {
    const { changes } = db.run(
      "UPDATE OR IGNORE users SET email = ?, auth_key_hash = ?, wrapped_key = ? WHERE id = ?",
      next.email,
      hashSecret(next.authKey),
      next.wrappedKey,
      user.id,
    );
    if (changes === 0) return { kind: "email-taken" };

    db.run("DELETE FROM tokens WHERE user_id = ?", user.id);
    // A reset page that's already open would make keys from the old email, which never sign in.
    db.run("DELETE FROM resets WHERE user_id = ?", user.id);
    const session: Session = {
      user: { ...user, email: next.email },
      wrappedKey: next.wrappedKey,
      ...issueToken(db, user.id, nowMs),
    };
    return { kind: "changed", session };
  });
}

/** Returns null if the email or key is wrong. */
export function verifyCredentials(
  db: Database,
  { email, authKey }: Credentials,
): Pick<Session, "user" | "wrappedKey"> | null {
  const row = db.get<User & { wrappedKey: string }>(
    `SELECT ${USER_COLUMNS}, wrapped_key AS wrappedKey FROM users WHERE email = ? AND auth_key_hash = ?`,
    email,
    hashSecret(authKey),
  );
  if (!row) return null;
  const { wrappedKey, ...user } = row;
  return { user, wrappedKey };
}

/** Only the hash is stored, so a leaked database doesn't leak usable tokens. */
export function issueToken(
  db: Database,
  userId: string,
  nowMs: number,
): Pick<Session, "token" | "expiresAtMs"> {
  db.run("DELETE FROM tokens WHERE expires_at_ms <= ?", nowMs);

  const token = randomBytes(32).toString("base64url");
  const expiresAtMs = nowMs + TOKEN_DURATION_MS;
  db.run(
    "INSERT INTO tokens (token_hash, user_id, expires_at_ms) VALUES (?, ?, ?)",
    hashSecret(token),
    userId,
    expiresAtMs,
  );
  return { token, expiresAtMs };
}

export function findUserByToken(
  db: Database,
  token: string,
  nowMs: number,
): User | null {
  return db.get<User>(
    `SELECT ${USER_COLUMNS} FROM tokens JOIN users ON users.id = tokens.user_id
     WHERE tokens.token_hash = ? AND tokens.expires_at_ms > ?`,
    hashSecret(token),
    nowMs,
  );
}

/** Keeps a token that's in use from expiring. An expired one stays expired. */
export function renewToken(db: Database, token: string, nowMs: number): void {
  const expiresAtMs = nowMs + TOKEN_DURATION_MS;
  db.run(
    `UPDATE tokens SET expires_at_ms = ?
     WHERE token_hash = ? AND expires_at_ms > ? AND expires_at_ms <= ?`,
    expiresAtMs,
    hashSecret(token),
    nowMs,
    expiresAtMs - RENEWAL_INTERVAL_MS,
  );
}

export function revokeToken(db: Database, token: string): void {
  db.run("DELETE FROM tokens WHERE token_hash = ?", hashSecret(token));
}

/** Replaces any reset the user already had. Like a token, only its hash is stored. */
export function createReset(
  db: Database,
  userId: string,
  nowMs: number,
): Reset {
  const secret = randomBytes(32).toString("base64url");
  const expiresAtMs = nowMs + RESET_DURATION_MS;
  db.run(
    "REPLACE INTO resets (user_id, secret_hash, expires_at_ms) VALUES (?, ?, ?)",
    userId,
    hashSecret(secret),
    expiresAtMs,
  );
  return { secret, expiresAtMs };
}

type ResettingUser = {
  id: string;
  email: string;
  recoveryWrappedKey: string;
};

/** Returns null if the reset was used or replaced, or has expired. */
export function findUserByReset(
  db: Database,
  secret: string,
  nowMs: number,
): ResettingUser | null {
  return db.get<ResettingUser>(
    `SELECT users.id, users.email, users.recovery_wrapped_key AS recoveryWrappedKey
     FROM resets JOIN users ON users.id = resets.user_id
     WHERE resets.secret_hash = ? AND resets.expires_at_ms > ?`,
    hashSecret(secret),
    nowMs,
  );
}

/** Sets a new password and signs the user out everywhere. Returns false if the reset is invalid. */
export function recoverUser(
  db: Database,
  secret: string,
  { authKey, wrappedKey }: PasswordKeys,
  nowMs: number,
): boolean {
  const user = findUserByReset(db, secret, nowMs);
  if (!user) return false;

  db.transaction(() => {
    db.run(
      "UPDATE users SET auth_key_hash = ?, wrapped_key = ? WHERE id = ?",
      hashSecret(authKey),
      wrappedKey,
      user.id,
    );
    db.run("DELETE FROM resets WHERE user_id = ?", user.id);
    db.run("DELETE FROM tokens WHERE user_id = ?", user.id);
  });
  return true;
}

/**
 * Replaces the user with a new one with the same email, and returns the old one's ID. The new ID
 * keeps what the old key encrypted, on their devices too, out of the new databases. Returns null if
 * the reset is invalid.
 */
export function replaceUser(
  db: Database,
  secret: string,
  keys: AccountKeys,
  nowMs: number,
): string | null {
  const user = findUserByReset(db, secret, nowMs);
  if (!user) return null;

  db.transaction(() => {
    deleteUser(db, user.id);
    createUser(db, { email: user.email, ...keys }, nowMs);
  });
  return user.id;
}

/**
 * For tokens, reset secrets and `authKey`s. The first two are random. An `authKey` is made from a
 * password by 600,000 rounds of PBKDF2, and a slower hash here wouldn't protect that password any
 * better: whoever has the database can try their guesses on `wrapped_key` instead.
 */
function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}
