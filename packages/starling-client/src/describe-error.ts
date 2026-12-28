import { ORPCError } from "@orpc/client";
import { OtherAccountError } from "./account";
import { UNREACHABLE } from "./api";

/**
 * The message to show the user when one of the account's actions fails, or null for an error that
 * wasn't written for them. That may be a bug: log it, and show words of your own.
 */
export function describeError(error: unknown): string | null {
  if (error instanceof OtherAccountError) return error.message;
  if (!(error instanceof ORPCError)) return null;
  // Starling never fails with one of these on purpose. It's a crash, or a proxy's "Bad Gateway".
  const isServerFault = error.status >= 500 && error.code !== UNREACHABLE;
  return isServerFault ? null : error.message;
}
