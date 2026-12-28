import { atom } from "nanostores";

export type Session =
  | { kind: "loading" }
  | { kind: "failed"; error: unknown }
  | { kind: "signed-out" }
  | { kind: "signed-in" };

export const $session = atom<Session>({ kind: "loading" });

/**
 * For when the server refuses a call because the session has expired, or the admin password has
 * changed. It refuses a wrong password at sign-in too, but there's no session to end then.
 */
export function endRefusedSession(): void {
  if ($session.get().kind === "signed-in") {
    $session.set({ kind: "signed-out" });
  }
}
