import type { Credentials, User } from "@sync/contract";
import { atom } from "nanostores";
import * as auth from "./auth";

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

export async function signUp(credentials: Credentials): Promise<void> {
  $session.set({ kind: "signed-in", user: await auth.signUp(credentials) });
}

export async function signIn(credentials: Credentials): Promise<void> {
  $session.set({ kind: "signed-in", user: await auth.signIn(credentials) });
}

export async function signOut(): Promise<void> {
  await auth.signOut();
  $session.set({ kind: "signed-out" });
}
