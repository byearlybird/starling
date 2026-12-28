import { createORPCClient, ORPCError } from "@orpc/client";
import type { ContractRouterClient } from "@orpc/contract";
import { ResponseValidationPlugin } from "@orpc/contract/plugins";
import { OpenAPILink } from "@orpc/openapi-client/fetch";
import { authContract } from "@starling/contract/auth";
import { API_PATH } from "@starling/contract/paths";

/** The code of the error when no reply came back. */
export const UNREACHABLE = "UNREACHABLE";

const publicContract = { auth: authContract };

/** Pass the user's token with the calls that need one. */
type CallContext = { token?: string };

export type Api = ContractRouterClient<typeof publicContract, CallContext>;

export function createApi(url: string): Api {
  return createORPCClient(
    new OpenAPILink<CallContext>(publicContract, {
      url: new URL(API_PATH, url),
      headers: ({ context }) => (context.token ? bearer(context.token) : {}),
      fetch: (request, init) => fetch(request, init).catch(throwUnreachable),
      plugins: [new ResponseValidationPlugin(publicContract)],
    }),
  );
}

/** A browser's own error differs by browser, and looks no different from a bug's. */
function throwUnreachable(cause: unknown): never {
  throw new ORPCError(UNREACHABLE, {
    status: 503,
    message: "Couldn’t reach the server. Check your connection and try again.",
    cause,
  });
}

export function bearer(token: string): { authorization: string } {
  return { authorization: `Bearer ${token}` };
}
