import { ORPCError } from "@orpc/server";
import type { User } from "@starling/contract";
import type { Database } from "./database";
import type { Context } from "./orpc";
import { findUserByToken, renewToken } from "./user-store";

export function readBearerToken(headers: Headers): string | null {
  return headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1] ?? null;
}

/** Using the token renews it. */
export function findSignedInUser(db: Database, token: string): User | null {
  const nowMs = Date.now();
  const user = findUserByToken(db, token, nowMs);
  if (user) renewToken(db, token, nowMs);
  return user;
}

export function requireSignedInUser({ db, reqHeaders }: Context): User {
  const token = readBearerToken(reqHeaders);
  const user = token && findSignedInUser(db, token);
  if (!user) throw invalidToken();
  return user;
}

export function invalidToken() {
  return new ORPCError("UNAUTHORIZED", {
    message: "Missing, expired or revoked token",
  });
}
