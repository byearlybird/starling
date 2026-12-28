import { ORPCError } from "@orpc/server";
import type { User } from "@starling/contract";
import type { Context } from "./orpc";
import { findUserByToken } from "./user-store";

export function readBearerToken(headers: Headers): string | null {
  return headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1] ?? null;
}

/** Whose token the request holds. */
export function requireSignedInUser({ db, reqHeaders }: Context): User {
  const token = readBearerToken(reqHeaders);
  const user = token && findUserByToken(db, token, Date.now());
  if (!user) {
    throw new ORPCError("UNAUTHORIZED", {
      message: "Missing, expired or revoked token",
    });
  }
  return user;
}
