import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import type { Database } from "./database";

export const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Sessions are signed rather than stored: they survive restarts, and changing
 * the admin password revokes all of them. The cost is that signing out only
 * clears the browser's cookie; it can't revoke a copied token.
 *
 * The secret keeps a leaked token from being used to guess the password offline.
 */
export function deriveSessionKey(
  secret: string,
  adminPassword: string,
): Buffer {
  return createHmac("sha256", secret).update(adminPassword).digest();
}

export function findOrCreateSessionSecret({ sql }: Database): string {
  const [stored] = sql
    .exec<{ value: string }>(
      "SELECT value FROM secrets WHERE name = 'admin_session'",
    )
    .toArray();
  if (stored) return stored.value;
  const secret = randomBytes(32).toString("base64url");
  sql.exec(
    "INSERT INTO secrets (name, value) VALUES ('admin_session', ?)",
    secret,
  );
  return secret;
}

export function createSessionToken(key: Buffer, nowMs: number): string {
  const expiresAtMs = String(nowMs + SESSION_DURATION_MS);
  return `${expiresAtMs}.${sign(key, expiresAtMs)}`;
}

export function isSessionTokenValid(
  key: Buffer,
  token: string,
  nowMs: number,
): boolean {
  const [expiresAtMs, signature, ...rest] = token.split(".");
  if (!expiresAtMs || !signature || rest.length > 0) return false;
  if (!secretsMatch(signature, sign(key, expiresAtMs))) return false;
  return nowMs < Number(expiresAtMs);
}

/** Hashes first because timingSafeEqual needs equal lengths and would otherwise reveal them. */
export function secretsMatch(a: string, b: string): boolean {
  return timingSafeEqual(sha256(a), sha256(b));
}

function sign(key: Buffer, value: string): string {
  return createHmac("sha256", key).update(value).digest("base64url");
}

function sha256(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}
