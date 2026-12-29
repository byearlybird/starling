import { UserSchema } from "@starling/contract/auth";
import * as z from "zod/mini";

/** Where it's stored. One Starling serves one app, so the page's origin holds only one account. */
export const SAVED_ACCOUNT_KEY = "starling:account";

const SavedAccountSchema = z.object({
  user: UserSchema,
  /** `null` once Starling has refused it. */
  token: z.nullable(z.string()),
  /** In base64. */
  accountKey: z.string(),
});
/** Whose data this device holds, kept in one piece so its parts never disagree. */
export type SavedAccount = z.infer<typeof SavedAccountSchema>;

export type AccountStorage = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem"
>;

export function readSavedAccount(
  storage: AccountStorage,
): SavedAccount | null {
  const json = storage.getItem(SAVED_ACCOUNT_KEY);
  if (json === null) return null;
  const parsed = SavedAccountSchema.safeParse(JSON.parse(json));
  // Nothing is lost: signing in again gives the same key, and opens the same files.
  if (!parsed.success) console.warn("Ignored an unreadable account", parsed.error);
  return parsed.data ?? null;
}
