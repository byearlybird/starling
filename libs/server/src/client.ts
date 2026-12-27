import { createORPCClient, onError, ORPCError } from "@orpc/client";
import type { ContractRouterClient } from "@orpc/contract";
import { ResponseValidationPlugin } from "@orpc/contract/plugins";
import { OpenAPILink } from "@orpc/openapi-client/fetch";
import { API_PATH, contract } from "@sync/contract";
import { endRefusedSession } from "./session";

/**
 * Each call rejects with an `ORPCError` when the server refuses it, and with something else when
 * it can't be reached or its reply doesn't fit the contract.
 */
export const api: ContractRouterClient<typeof contract> = createORPCClient(
  new OpenAPILink(contract, {
    url: () => new URL(API_PATH, window.location.origin),
    plugins: [new ResponseValidationPlugin(contract)],
    interceptors: [
      onError((error) => {
        const isUnauthorized =
          error instanceof ORPCError && error.code === "UNAUTHORIZED";
        if (isUnauthorized) endRefusedSession();
      }),
    ],
  }),
);

export function logAndDescribeError(error: unknown): string {
  logUnexpectedError(error);
  return describeError(error);
}

/** The server's own messages are written to be shown. */
export function describeError(error: unknown): string {
  return error instanceof ORPCError
    ? error.message
    : "Something went wrong. Check your connection and try again.";
}

/** Anything the server didn't send on purpose may be a bug. */
export function logUnexpectedError(error: unknown): void {
  if (!(error instanceof ORPCError)) console.error(error);
}
