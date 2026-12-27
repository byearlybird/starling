// Every error that StarlingDB throws has a `code`, as core's do, so that an app tells errors apart
// the same way wherever they come from.
import type { DbError, ErrorCode } from "@starlingdb/core";

/** Returns an error with `code`. */
export function dbError(code: ErrorCode, message: string): DbError {
  return Object.assign(new Error(message), { code });
}
