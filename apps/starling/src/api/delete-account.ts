import type { Store } from "./store";
import { deleteUser } from "./user-store";

/** Databases first, so that if they can't be deleted, the user is still there to try again. */
export function deleteAccount(
  { db, userDatabases }: Pick<Store, "db" | "userDatabases">,
  userId: string,
): void {
  userDatabases.deleteAll(userId);
  deleteUser(db, userId);
}
