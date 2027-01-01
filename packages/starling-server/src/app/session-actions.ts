import { api } from "./client";
import { $session } from "./session";

/** Always notifies the router, even if nothing changed, so the current page loads again. */
export async function readSession(): Promise<void> {
  try {
    const { signedIn } = await api.admin.session.read();
    $session.set({ kind: signedIn ? "signed-in" : "signed-out" });
  } catch (error) {
    $session.set({ kind: "failed", error });
  }
}

export async function signIn(password: string): Promise<void> {
  await api.admin.session.create({ password });
  $session.set({ kind: "signed-in" });
}

export async function signOut(): Promise<void> {
  await api.admin.session.delete();
  $session.set({ kind: "signed-out" });
}
