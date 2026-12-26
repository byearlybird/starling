import { createORPCClient, ORPCError } from "@orpc/client";
import type { ContractRouterClient } from "@orpc/contract";
import { ResponseValidationPlugin } from "@orpc/contract/plugins";
import { OpenAPILink } from "@orpc/openapi-client/fetch";
import {
  API_PATH,
  contract,
  type Credentials,
  type Session,
  type User,
} from "@sync/contract";

/** Bun fills this in when it bundles the page, and `index.ts` checks that it's set. */
export const SYNC_URL = process.env.BUN_PUBLIC_SYNC_URL!;

/** Kept in localStorage, so a reload stays signed in. */
const TOKEN_KEY = "token";

/** Just the public API: the admin's is closed to other origins. */
const publicContract = { auth: contract.auth };

const api: ContractRouterClient<typeof publicContract> = createORPCClient(
  new OpenAPILink(publicContract, {
    url: new URL(API_PATH, SYNC_URL),
    headers: readAuthHeaders,
    plugins: [new ResponseValidationPlugin(publicContract)],
  }),
);

/** Empty if nobody is signed in. */
export function readAuthHeaders(): Record<string, string> {
  const token = localStorage.getItem(TOKEN_KEY);
  return token ? { authorization: `Bearer ${token}` } : {};
}

export async function signUp(credentials: Credentials): Promise<User> {
  return startSession(await api.auth.signUp(credentials));
}

export async function signIn(credentials: Credentials): Promise<User> {
  return startSession(await api.auth.signIn(credentials));
}

/** Returns null if nobody is signed in, or their token has expired or been revoked. */
export async function readCurrentUser(): Promise<User | null> {
  if (!localStorage.getItem(TOKEN_KEY)) return null;
  try {
    const { user } = await api.auth.user();
    return user;
  } catch (error) {
    if (!(error instanceof ORPCError) || error.code !== "UNAUTHORIZED") {
      throw error;
    }
    localStorage.removeItem(TOKEN_KEY);
    return null;
  }
}

export async function signOut(): Promise<void> {
  await api.auth.signOut();
  localStorage.removeItem(TOKEN_KEY);
}

export function logAndDescribeError(error: unknown): string {
  logUnexpectedError(error);
  return describeError(error);
}

/** The server's own messages are written to be shown. */
export function describeError(error: unknown): string {
  return error instanceof ORPCError
    ? error.message
    : `Something went wrong with Sync at ${SYNC_URL}. Is it running?`;
}

/** Anything the server didn't send on purpose may be a bug. */
export function logUnexpectedError(error: unknown): void {
  if (!(error instanceof ORPCError)) console.error(error);
}

function startSession({ user, token }: Session): User {
  localStorage.setItem(TOKEN_KEY, token);
  return user;
}
