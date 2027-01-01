import { createORPCClient, onError, ORPCError } from "@orpc/client";
import type { ContractRouterClient } from "@orpc/contract";
import { ResponseValidationPlugin } from "@orpc/contract/plugins";
import { OpenAPILink } from "@orpc/openapi-client/fetch";
import { authContract } from "@starling/contract/auth";
import { DEFAULT_BASE_PATH } from "@starling/contract/paths";
import { StarlingError, UNREACHABLE } from "./starling-error";

const publicContract = { auth: authContract };

type CallContext = { token?: string };

export type Api = ContractRouterClient<typeof publicContract, CallContext>;

export function createApi(url: string): Api {
  return createORPCClient(
    new OpenAPILink<CallContext>(publicContract, {
      url: new URL(DEFAULT_BASE_PATH, url),
      headers: ({ context }) => (context.token ? bearer(context.token) : {}),
      fetch: (request, init) => fetch(request, init).catch(throwUnreachable),
      interceptors: [onError(throwOwnError)],
      plugins: [new ResponseValidationPlugin(publicContract)],
    }),
  );
}

/** A browser's own error differs by browser, and looks no different from a bug's. */
function throwUnreachable(cause: unknown): never {
  throw new StarlingError(
    UNREACHABLE,
    "Couldn’t reach the server. Check your connection and try again.",
    { cause },
  );
}

/** So that apps don't depend on oRPC. */
function throwOwnError(error: unknown): void {
  if (!(error instanceof ORPCError)) return;
  const { code, status, message } = error;
  // Starling never refuses with one of these. It's a crash, or a proxy's "Bad Gateway".
  if (status >= 500)
    throw new Error(`Starling failed: ${status} ${message}`, { cause: error });
  throw new StarlingError(code, message, { cause: error });
}

export function bearer(token: string): { authorization: string } {
  return { authorization: `Bearer ${token}` };
}
