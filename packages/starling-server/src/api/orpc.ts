import { implement, ORPCError } from "@orpc/server";
import { contract } from "@starling/contract";
import type { RateLimiter } from "./rate-limit";
import type { Database, UserDatabases } from "./store";

export type Context = {
  db: Database;
  userDatabases: UserDatabases;
  /**
   * Who a request is from, by its headers, or `null`. All that syncing knows of accounts. It's
   * synchronous, so that the user can't be deleted between this and the sync that follows.
   */
  authenticate: (headers: Headers) => { id: string } | null;
  adminPassword: string;
  adminSessionKey: Buffer;
  secureCookie: boolean;
  dashboardName: string;
  rateLimiters: Record<RateLimitedAction, RateLimiter>;
  /** Who the rate limits count this request against. */
  clientKey: string;
  reqHeaders: Headers;
  /** `ResponseHeadersPlugin` adds these to the answer, refusals included. */
  resHeaders: Headers;
};

export type RateLimitedAction = "signUp" | "signIn" | "adminSignIn";

/**
 * Input is parsed by the contract before a handler runs, and what a handler returns after it.
 * Middleware always runs before parsing, so what it refuses or counts includes invalid input.
 */
export const os = implement(contract)
  .$config({ initialInputValidationIndex: Infinity })
  .$context<Context>();

export function invalidToken(): Error {
  return new ORPCError("UNAUTHORIZED", {
    message: "Missing, expired or revoked token",
  });
}

export function rateLimited(action: RateLimitedAction) {
  return os.middleware(({ context, next }) => {
    const waitMs = context.rateLimiters[action](context.clientKey, Date.now());
    if (waitMs === 0) return next();

    context.resHeaders.set("retry-after", String(Math.ceil(waitMs / 1000)));
    throw new ORPCError("TOO_MANY_REQUESTS", {
      message: "Too many attempts. Try again later.",
    });
  });
}
