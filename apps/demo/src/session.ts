import type { Login, NewAccount } from "@sync/account-key";
import type { User } from "@sync/contract";
import { atom } from "nanostores";
import * as auth from "./auth";
import { deleteLocalTodos } from "./database-client";

export type Session =
  | { kind: "loading" }
  | { kind: "failed"; error: unknown }
  | { kind: "signed-out" }
  | { kind: "signed-in"; user: User };

export const $session = atom<Session>({ kind: "loading" });

export async function readSession(): Promise<void> {
  try {
    const user = await auth.readCurrentUser();
    $session.set(
      user ? { kind: "signed-in", user } : { kind: "signed-out" },
    );
  } catch (error) {
    $session.set({ kind: "failed", error });
  }
}

export async function signUp(
  email: string,
  account: NewAccount,
): Promise<void> {
  $session.set({ kind: "signed-in", user: await auth.signUp(email, account) });
}

export async function signIn(login: Login): Promise<void> {
  $session.set({ kind: "signed-in", user: await auth.signIn(login) });
}

export async function changeLogin(current: Login, next: Login): Promise<void> {
  const user = await auth.changeLogin(current, next);
  $session.set({ kind: "signed-in", user });
}

export async function deleteAccount(user: User, password: string): Promise<void> {
  await auth.deleteAccount({ email: user.email, password });
  $session.set({ kind: "signed-out" });
  await deleteLocalTodos(user.id);
}

export async function signOut(): Promise<void> {
  await auth.signOut();
  $session.set({ kind: "signed-out" });
}
