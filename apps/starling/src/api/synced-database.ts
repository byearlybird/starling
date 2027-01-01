import type { Db, DbError, SyncReply } from "@byearlybird/starling-db";
import type { Collection } from "@starling/contract";

const MAX_RECORDS_PER_COLLECTION = 100;

export type SyncResult =
  | { kind: "synced"; reply: SyncReply }
  | { kind: "invalid-request"; message: string }
  | { kind: "deleted" };

/** `answer` has StarlingDB answer a request, and changes nothing if that throws. */
export function answerOrRefuse(answer: () => SyncReply): SyncResult {
  try {
    return { kind: "synced", reply: answer() };
  } catch (error) {
    const { code, message } = error as DbError;
    // Any other code is the server's fault.
    if (code === "invalid" || code === "version") {
      return { kind: "invalid-request", message };
    }
    throw error;
  }
}

export function readCollections(open: Db): Collection[] {
  return open.collections().map((collection) => ({
    name: collection,
    recordCount: open.count(collection),
    records: open.query(collection, { limit: MAX_RECORDS_PER_COLLECTION }),
  }));
}
