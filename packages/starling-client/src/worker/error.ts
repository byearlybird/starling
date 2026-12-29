import type { ErrorCode } from "@byearlybird/starling-db";

type ClientErrorCode = ErrorCode | "network" | "http" | "worker";

/** An error with a `code`, as StarlingDB's have, so that an app tells both apart the same way. */
export function dbError(
  code: ClientErrorCode,
  message: string,
  { cause, ...details }: { cause?: unknown; status?: number } = {},
): Error & { code: ClientErrorCode } {
  return Object.assign(new Error(message, { cause }), { code, ...details });
}
