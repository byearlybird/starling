import { describeError } from "@byearlybird/starling-client";

export function logAndDescribeError(error: unknown): string {
  const message = describeError(error);
  if (message !== null) return message;
  // It may be a bug.
  console.error(error);
  return "Something went wrong.";
}
