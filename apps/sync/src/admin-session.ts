import {
  createHash,
  createHmac,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";

export const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Sessions are signed rather than stored: they survive restarts, and changing
 * the admin password revokes all of them. The cost is that signing out only
 * clears the browser's cookie; it can't revoke a copied token.
 *
 * scrypt makes it expensive to guess the password offline from a leaked token.
 */
export function deriveSessionKey(adminPassword: string): Buffer {
  return scryptSync(adminPassword, "sync:session", 32);
}

/** A token is `<expiresAtMs>.<signature>`. */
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
