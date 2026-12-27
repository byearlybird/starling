import { createORPCClient, ORPCError } from "@orpc/client";
import type { ContractRouterClient } from "@orpc/contract";
import { ResponseValidationPlugin } from "@orpc/contract/plugins";
import { OpenAPILink } from "@orpc/openapi-client/fetch";
import {
  deriveFieldKey,
  derivePasswordKeys,
  rewrapAccountKey,
  unwrapAccountKey,
  type Login,
  type NewAccount,
} from "@sync/account-key";
import {
  API_PATH,
  contract,
  type Session,
  type User,
} from "@sync/contract";

/** Bun fills this in when it bundles the page, and `index.ts` checks that it's set. */
export const SYNC_URL = process.env.BUN_PUBLIC_SYNC_URL!;

// Kept in localStorage, so a reload stays signed in and can still decrypt.
const TOKEN_KEY = "token";
const FIELD_KEY_KEY = "field-key";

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

/** Encrypts the signed-in user's private fields, as `@sync/client/fields` takes it. */
export function readFieldKey(): string {
  const fieldKey = localStorage.getItem(FIELD_KEY_KEY);
  if (!fieldKey) throw new Error("Read the field key with nobody signed in");
  return fieldKey;
}

export async function signUp(
  email: string,
  { keys, accountKey }: NewAccount,
): Promise<User> {
  return startSession(await api.auth.signUp({ email, ...keys }), accountKey);
}

export async function signIn(login: Login): Promise<User> {
  const { authKey, wrappingKey } = await derivePasswordKeys(login);
  const session = await api.auth.signIn({ email: login.email, authKey });
  const accountKey = await unwrapAccountKey(session.wrappedKey, wrappingKey);
  return startSession(session, accountKey);
}

/** Returns null if nobody is signed in, or their token has expired or been revoked. */
export async function readCurrentUser(): Promise<User | null> {
  const canResume =
    localStorage.getItem(TOKEN_KEY) && localStorage.getItem(FIELD_KEY_KEY);
  if (!canResume) return null;
  try {
    const { user } = await api.auth.user();
    return user;
  } catch (error) {
    if (!(error instanceof ORPCError) || error.code !== "UNAUTHORIZED") {
      throw error;
    }
    endSession();
    return null;
  }
}

/** Signs the user out everywhere else. A new email needs new keys as much as a new password does. */
export async function changeLogin(current: Login, next: Login): Promise<User> {
  const { authKey, wrappingKey } = await derivePasswordKeys(current);
  const credentials = { email: current.email, authKey };
  // For the wrapped key. The change revokes the token that comes with it.
  const { wrappedKey } = await api.auth.signIn(credentials);
  const session = await api.auth.changeCredentials({
    current: credentials,
    next: {
      email: next.email,
      ...(await rewrapAccountKey({ wrappedKey, wrappingKey, login: next })),
    },
  });
  return startSession(session, await unwrapAccountKey(wrappedKey, wrappingKey));
}

export async function deleteAccount(login: Login): Promise<void> {
  const { authKey } = await derivePasswordKeys(login);
  await api.auth.deleteAccount({ email: login.email, authKey });
  endSession();
}

export async function signOut(): Promise<void> {
  await api.auth.signOut();
  endSession();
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

async function startSession(
  { user, token }: Session,
  accountKey: CryptoKey,
): Promise<User> {
  const fieldKey = await deriveFieldKey(accountKey, "demo");
  localStorage.setItem(FIELD_KEY_KEY, fieldKey.toBase64());
  localStorage.setItem(TOKEN_KEY, token);
  return user;
}

function endSession(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(FIELD_KEY_KEY);
}
