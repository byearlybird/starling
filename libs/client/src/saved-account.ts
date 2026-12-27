import { UserSchema } from "@sync/contract/auth";
import * as z from "zod/mini";

const SavedAccountSchema = z.object({
  user: UserSchema,
  /** `null` once Sync has refused it. */
  token: z.nullable(z.string()),
  /** In base64. The account key itself isn't kept, as it opens the user's data in every app. */
  fieldKey: z.string(),
});
/** Whose data this device holds, kept in one piece so its parts never disagree. */
export type SavedAccount = z.infer<typeof SavedAccountSchema>;

export type AccountStorage = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem"
>;

/** Null if nobody is signed in. */
export function readSavedAccount(
  storage: AccountStorage,
  key: string,
): SavedAccount | null {
  const json = storage.getItem(key);
  if (json === null) return null;
  const parsed = SavedAccountSchema.safeParse(JSON.parse(json));
  // Nothing is lost: signing in again gives the same key, and opens the same files.
  if (!parsed.success) console.warn("Ignored an unreadable account", parsed.error);
  return parsed.data ?? null;
}

export function writeSavedAccount(
  storage: AccountStorage,
  key: string,
  account: SavedAccount,
): void {
  storage.setItem(key, JSON.stringify(account));
}
