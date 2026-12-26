import { createORPCClient, ORPCError } from "@orpc/client";
import type { ContractRouterClient } from "@orpc/contract";
import { ResponseValidationPlugin } from "@orpc/contract/plugins";
import { OpenAPILink } from "@orpc/openapi-client/fetch";
import { API_PATH, contract } from "@sync/contract";

/**
 * Each call rejects with an `ORPCError` when the server refuses it, and with something else when
 * it can't be reached or its reply doesn't fit the contract.
 */
export const api: ContractRouterClient<typeof contract> = createORPCClient(
  new OpenAPILink(contract, {
    url: () => new URL(API_PATH, window.location.origin),
    plugins: [new ResponseValidationPlugin(contract)],
  }),
);

/** The server's own messages are written to be shown. Anything else may be a bug, so it's logged. */
export function logAndDescribeError(error: unknown): string {
  if (error instanceof ORPCError) return error.message;
  console.error(error);
  return "Something went wrong. Check your connection and try again.";
}
