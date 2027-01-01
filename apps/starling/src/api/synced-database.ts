import type {
  Db,
  DbError,
  SyncReply,
  SyncRequest,
} from "@byearlybird/starling-db";
import type { Collection, UserDatabase } from "@starling/contract";

const MAX_RECORDS_PER_COLLECTION = 100;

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

/** Throws the error again if it's the server's fault. */
export function toInvalidRequest(error: unknown): SyncResult {
  const { code, message } = error as DbError;
  if (code !== "invalid" && code !== "version") throw error;
  return { kind: "invalid-request", message };
}

export function readCollections(open: Db): Collection[] {
  return open.collections().map((collection) => ({
    name: collection,
    recordCount: open.count(collection),
    records: open.query(collection, { limit: MAX_RECORDS_PER_COLLECTION }),
  }));
}
