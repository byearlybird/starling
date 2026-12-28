import { ORPCError, OtherAccountError } from "@byearlybird/starling-client";

export function logAndDescribeError(error: unknown): string {
  // Starling's and its client's own messages are written to be shown.
  if (error instanceof ORPCError || error instanceof OtherAccountError) {
    return error.message;
  }
  // Any other error may be a bug.
  console.error(error);
  return "Something went wrong.";
}
