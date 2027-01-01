import type { SyncReply, SyncRequest } from "@byearlybird/starling-db";
import type { Collection, UserDatabase } from "@starling/contract";

/** One of a user's StarlingDB databases, wherever the host keeps it. Their first sync makes it. */
export type SyncedDatabase = {
  /** A sync that fails changes nothing. */
  answerSync(request: SyncRequest): Promise<SyncResult>;
  /** `null` if it was never synced. */
  readDetails(): Promise<DatabaseDetails | null>;
  /** `null` if it was never synced. */
  readCollections(): Promise<Collection[] | null>;
  /** For good: a sync that was on its way when the user was deleted mustn't bring the data back. */
  delete(): Promise<void>;
};

export type FindSyncedDatabase = (
  userId: string,
  name: string,
) => SyncedDatabase;

export type DatabaseDetails = Omit<UserDatabase, "name">;

export type SyncResult =
  | { kind: "synced"; reply: SyncReply }
  | { kind: "invalid-request"; message: string }
  | { kind: "deleted" };
