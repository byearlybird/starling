import { ORPCError } from "@orpc/server";
import type { User } from "@starling/contract";
import type { Context } from "./orpc";
import { findUserByToken, renewToken } from "./user-store";

export function readBearerToken(headers: Headers): string | null {
  return headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1] ?? null;
}

/** Using the token renews it. */
export function requireSignedInUser({ db, reqHeaders }: Context): User {
  const token = readBearerToken(reqHeaders);
  const nowMs = Date.now();
  const user = token && findUserByToken(db, token, nowMs);
  if (!user) throw invalidToken();
  renewToken(db, token, nowMs);
  return user;
}

export function invalidToken(): Error {
  return new ORPCError("UNAUTHORIZED", {
    message: "Missing, expired or revoked token",
  });
}
