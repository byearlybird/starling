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
import { hashAuthKey, isAuthKeyForHash } from "./auth-key-hash";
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
export async function createUser(
  db: Database,
  credentials: NewCredentials,
  nowMs: number,
): Promise<User | null> {
  const authKeyHash = await hashAuthKey(credentials.authKey);
  return insertUser(db, credentials, authKeyHash, nowMs);
}

function insertUser(
  db: Database,
  { email, wrappedKey, recoveryWrappedKey }: Omit<NewCredentials, "authKey">,
  authKeyHash: string,
  nowMs: number,
): User | null {
  const user: User = { id: randomUUID(), email, createdAtMs: nowMs };
  const { changes } = db.run(
    `INSERT INTO users (id, email, auth_key_hash, wrapped_key, recovery_wrapped_key, created_at_ms)
     VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (email) DO NOTHING`,
    user.id,
    user.email,
    authKeyHash,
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

/** Also revokes the user's tokens and any reset, and deletes their databases. */
export function deleteUser(db: Database, userId: string): void {
  db.run("DELETE FROM users WHERE id = ?", userId);
}

/** Returns null if the email or key is wrong. */
export async function startSession(
  db: Database,
  credentials: Credentials,
  nowMs: number,
): Promise<Session | null> {
  return withVerifiedUser(db, credentials, ({ user, wrappedKey }) => ({
    user,
    wrappedKey,
    ...issueToken(db, user.id, nowMs),
  }));
}

type CredentialsChangeResult =
  | { kind: "changed"; session: Session }
  | { kind: "wrong-credentials" }
  | { kind: "email-taken" };

/** Also revokes the user's other tokens and any reset. */
export async function changeCredentials(
  db: Database,
  { current, next }: CredentialsChange,
  nowMs: number,
): Promise<CredentialsChangeResult> {
  // Before the check, as nothing slow can come between it and the change.
  const authKeyHash = await hashAuthKey(next.authKey);

  const result = await withVerifiedUser(db, current, ({ user }) =>
    db.transaction((): CredentialsChangeResult => {
      const { changes } = db.run(
        "UPDATE OR IGNORE users SET email = ?, auth_key_hash = ?, wrapped_key = ? WHERE id = ?",
        next.email,
        authKeyHash,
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
    }),
  );
  return result ?? { kind: "wrong-credentials" };
}

/**
 * Returns what `act` does, or null if the email or key is wrong. `act` is synchronous, so nothing
 * can change the user between the check and what it does.
 */
export async function withVerifiedUser<Result>(
  db: Database,
  { email, authKey }: Credentials,
  act: (verified: Pick<Session, "user" | "wrappedKey">) => Result,
): Promise<Result | null> {
  const row = db.get<User & { authKeyHash: string; wrappedKey: string }>(
    `SELECT ${USER_COLUMNS}, auth_key_hash AS authKeyHash, wrapped_key AS wrappedKey FROM users WHERE email = ?`,
    email,
  );
  if (!row) {
    // Take as long as a wrong password would, so timing doesn't reveal which emails exist.
    await hashAuthKey(authKey);
    return null;
  }

  const { authKeyHash, wrappedKey, ...user } = row;
  const isRightKey = await isAuthKeyForHash(authKey, authKeyHash);
  if (!isRightKey) return null;

  // The slow check above leaves time for the password to be replaced or the user deleted. The old
  // password mustn't pass then.
  const isUnchanged = db.get(
    "SELECT 1 FROM users WHERE id = ? AND auth_key_hash = ?",
    user.id,
    authKeyHash,
  );
  return isUnchanged ? act({ user, wrappedKey }) : null;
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
    hashToken(token),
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
    hashToken(token),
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
    hashToken(token),
    nowMs,
    expiresAtMs - RENEWAL_INTERVAL_MS,
  );
}

export function revokeToken(db: Database, token: string): void {
  db.run("DELETE FROM tokens WHERE token_hash = ?", hashToken(token));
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
    hashToken(secret),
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
    hashToken(secret),
    nowMs,
  );
}

/** Returns false if the reset is invalid, such as when another request has just used it. */
function consumeReset(db: Database, secret: string, nowMs: number): boolean {
  const { changes } = db.run(
    "DELETE FROM resets WHERE secret_hash = ? AND expires_at_ms > ?",
    hashToken(secret),
    nowMs,
  );
  return changes === 1;
}

/** Sets a new password and signs the user out everywhere. Returns false if the reset is invalid. */
export async function recoverUser(
  db: Database,
  secret: string,
  { authKey, wrappedKey }: PasswordKeys,
  nowMs: number,
): Promise<boolean> {
  // Before the slow hash, so that guesses are cheap to refuse.
  const user = findUserByReset(db, secret, nowMs);
  if (!user) return false;
  const authKeyHash = await hashAuthKey(authKey);

  return db.transaction(() => {
    if (!consumeReset(db, secret, nowMs)) return false;
    db.run(
      "UPDATE users SET auth_key_hash = ?, wrapped_key = ? WHERE id = ?",
      authKeyHash,
      wrappedKey,
      user.id,
    );
    db.run("DELETE FROM tokens WHERE user_id = ?", user.id);
    return true;
  });
}

/**
 * Replaces the user with a new one with the same email, which deletes the old one's databases. The
 * new ID keeps what the old key encrypted, on their devices too, out of the new databases. Returns
 * false if the reset is invalid.
 */
export async function replaceUser(
  db: Database,
  secret: string,
  keys: AccountKeys,
  nowMs: number,
): Promise<boolean> {
  // Before the slow hash, so that guesses are cheap to refuse.
  const user = findUserByReset(db, secret, nowMs);
  if (!user) return false;
  const authKeyHash = await hashAuthKey(keys.authKey);

  return db.transaction(() => {
    if (!consumeReset(db, secret, nowMs)) return false;
    deleteUser(db, user.id);
    insertUser(db, { email: user.email, ...keys }, authKeyHash, nowMs);
    return true;
  });
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
