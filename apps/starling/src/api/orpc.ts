import type { Database } from "bun:sqlite";
import { implement, ORPCError } from "@orpc/server";
import { contract } from "@starling/contract";
import type { RateLimiter } from "./rate-limit";

export type Context = {
  db: Database;
  /** Holds a directory for each user. */
  usersDir: string;
  adminPassword: string;
  adminSessionKey: Buffer;
  /** Browsers drop Secure cookies on plain HTTP, so this is off in development. */
  secureCookie: boolean;
  dashboardName: string;
  rateLimiters: Record<RateLimitedAction, RateLimiter>;
  /** Who the rate limits count this request against. */
  clientKey: string;
  reqHeaders: Headers;
  /** `ResponseHeadersPlugin` adds these to the answer, refusals included. */
  resHeaders: Headers;
  /** Bun adds any changes to the answer. */
  cookies: Bun.CookieMap;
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
