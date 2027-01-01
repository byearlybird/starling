import { ORPCError } from "@orpc/server";
import type { User } from "@starling/contract";
import type { Context } from "./orpc";
import type { Database } from "./store";
import { findUserByToken, renewToken } from "./user-store";

export function readBearerToken(headers: Headers): string | null {
  return headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1] ?? null;
}

/** Using the token renews it. */
export function findSignedInUser(db: Database, headers: Headers): User | null {
  const token = readBearerToken(headers);
  if (!token) return null;
  const nowMs = Date.now();
  const user = findUserByToken(db, token, nowMs);
  if (!user) return null;
  renewToken(db, token, nowMs);
  return user;
}

export function requireSignedInUser({ db, reqHeaders }: Context): User {
  const user = findSignedInUser(db, reqHeaders);
  if (!user) throw invalidToken();
  return user;
}

export function invalidToken(): Error {
  return new ORPCError("UNAUTHORIZED", {
    message: "Missing, expired or revoked token",
  });
}
