import type { Context } from "./orpc";
import { deleteUser } from "./user-store";

/** Databases first, so that if they can't be deleted, the user is still there to try again. */
export function deleteAccount(
  { db, userDatabases }: Pick<Context, "db" | "userDatabases">,
  userId: string,
): void {
  userDatabases.deleteAll(userId);
  deleteUser(db, userId);
}
