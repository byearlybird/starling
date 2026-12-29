import { UserSchema } from "@starling/contract/auth";
import * as z from "zod/mini";

const SavedAccountSchema = z.object({
  user: UserSchema,
  /** `null` once Starling has refused it. */
  token: z.nullable(z.string()),
  /** In base64. */
  accountKey: z.string(),
});

const SavedCopySchema = z.object({
  copyId: z.string(),
  account: z.nullable(SavedAccountSchema),
  /** A copy that a sign-in is filling, to show next. Saved so that no tab deletes its files. */
  joiningCopyId: z.nullable(z.string()),
});

export type SavedAccount = z.infer<typeof SavedAccountSchema>;
/** Saved in one piece, so its parts never disagree. */
export type SavedCopy = z.infer<typeof SavedCopySchema>;

export type AccountCopy = SavedCopy & { account: SavedAccount };

/** One Starling serves one app, so the page's origin holds only one. */
export const SAVED_COPY_KEY = "starling:copy";

export type AccountStorage = Pick<Storage, "getItem" | "setItem">;

/**
 * Starts a copy if there is none. Throws if the saved one is unreadable, as starting another in its
 * place would delete its files.
 */
export function readOrStartCopy(storage: AccountStorage): SavedCopy {
  const json = storage.getItem(SAVED_COPY_KEY);
  if (json !== null) return SavedCopySchema.parse(JSON.parse(json));
  const started = startSignedOutCopy();
  storage.setItem(SAVED_COPY_KEY, JSON.stringify(started));
  return started;
}

export function startSignedOutCopy(): SavedCopy {
  return { copyId: crypto.randomUUID(), account: null, joiningCopyId: null };
}
