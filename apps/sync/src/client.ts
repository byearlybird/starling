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

/** The server's own messages are written to be shown. */
export function errorMessage(error: unknown): string {
  return error instanceof ORPCError
    ? error.message
    : "Can’t reach the server. Try again.";
}
