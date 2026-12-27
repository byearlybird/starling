import type { Database } from "bun:sqlite";
import { deleteUserDatabases } from "./user-databases";
import { deleteUser } from "./user-store";

/** Databases first, so that if they can't be deleted, the user is still there to try again. */
export function deleteAccount(
  db: Database,
  usersDir: string,
  userId: string,
): void {
  deleteUserDatabases(usersDir, userId);
  deleteUser(db, userId);
}
