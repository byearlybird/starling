import { OtherAccountError } from "./account";
import { StarlingError } from "./starling-error";

/**
 * The message to show the user when one of the account's actions fails, or null for an error that
 * wasn't written for them. That may be a bug: log it, and show words of your own.
 */
export function describeError(error: unknown): string | null {
  const isForUser =
    error instanceof StarlingError || error instanceof OtherAccountError;
  return isForUser ? error.message : null;
}
