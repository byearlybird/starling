import { implement, ORPCError } from "@orpc/server";
import { contract } from "@starling/contract";
import type { Database } from "./database";
import type { RateLimiter } from "./rate-limit";
import type { UserDatabases } from "./user-databases";

export type Context = {
  db: Database;
  userDatabases: UserDatabases;
  /** Call it after deleting a user. It keeps trying until their databases are gone. */
  deleteLeftDatabasesSoon: () => void;
  adminPassword: string;
  adminSessionKey: Buffer;
  /** Some browsers drop Secure cookies on plain HTTP, so this is off on localhost. */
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
