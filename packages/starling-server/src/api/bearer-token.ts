import { ORPCError } from "@orpc/server";
import type { User } from "@starling/contract";
import type { Context } from "./orpc";
import { findUserByToken, renewToken } from "./user-store";

export function readBearerToken(headers: Headers): string | null {
  return headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1] ?? null;
}

/** Whose token the request holds. Using the token renews it. */
export function requireSignedInUser({ db, reqHeaders }: Context): User {
  const token = readBearerToken(reqHeaders);
  const nowMs = Date.now();
  const user = token && findUserByToken(db, token, nowMs);
  if (!user) {
    throw new ORPCError("UNAUTHORIZED", {
      message: "Missing, expired or revoked token",
    });
  }
  renewToken(db, token, nowMs);
  return user;
}
