import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import type { Database } from "./database";

export const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000;
const SECRET_KEY = "adminSessionSecret";

/**
 * Sessions are signed rather than stored: they survive restarts, and changing
 * the admin password revokes all of them. The cost is that signing out only
 * clears the browser's cookie; it can't revoke a copied token.
 *
 * The secret keeps a leaked token from being used to guess the password offline.
 */
export function deriveSessionKey(
  secret: Uint8Array,
  adminPassword: string,
): Buffer {
  return createHmac("sha256", secret).update(adminPassword).digest();
}

/** Random, and made when Starling first runs. */
export function findOrCreateSessionSecret({
  kv,
}: Pick<Database, "kv">): Uint8Array {
  const stored = kv.get<Uint8Array>(SECRET_KEY);
  if (stored) return stored;
  const secret = new Uint8Array(randomBytes(32));
  kv.put(SECRET_KEY, secret);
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
