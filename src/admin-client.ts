import type { SessionStatus, UserList } from "./admin-routes";
import type { Credentials } from "./credentials";
import type { User } from "./user-store";

/** Carries the server's own message, which is written to be shown. */
export class ApiError extends Error {}

export async function fetchSignedIn(): Promise<boolean> {
  const response = await request("GET", "/api/admin/session");
  const { signedIn } = (await response.json()) as SessionStatus;
  return signedIn;
}

export async function signIn(password: string): Promise<void> {
  await request("POST", "/api/admin/session", { password });
}

export async function signOut(): Promise<void> {
  await request("DELETE", "/api/admin/session");
}

export async function fetchUsers(): Promise<User[]> {
  const response = await request("GET", "/api/admin/users");
  const { users } = (await response.json()) as UserList;
  return users;
}

export async function createUser(credentials: Credentials): Promise<void> {
  await request("POST", "/api/admin/users", credentials);
}

export async function deleteUser(userId: string): Promise<void> {
  await request("DELETE", `/api/admin/users/${userId}`);
}

export function errorMessage(error: unknown): string {
  return error instanceof ApiError
    ? error.message
    : "Can’t reach the server. Try again.";
}

async function request(
  method: string,
  path: string,
  body?: unknown,
): Promise<Response> {
  const response = await fetch(path, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.ok) return response;
  const { error } = (await response.json()) as { error: string };
  throw new ApiError(error);
}
