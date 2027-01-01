import {
  Db,
  initSync,
  type DbError,
  type SyncRequest,
} from "@byearlybird/starling-db/wasm";
import wasm from "@byearlybird/starling-db/starling-db_bg.wasm";
import type { DurableObjectStorage } from "@cloudflare/workers-types";
import type { Collection } from "@starling/contract";
import { DurableObject } from "cloudflare:workers";
import type { SyncResult } from "../api/store";
import {
  openDatabaseFile,
  readFileDetails,
  type DatabaseDetails,
} from "./database-file";

initSync({ module: wasm });

const MAX_RECORDS_PER_COLLECTION = 100;
const IS_DELETED_KEY = "isDeleted";

export class StarlingDatabase extends DurableObject {
  answerSync(request: SyncRequest): SyncResult {
    const { storage } = this.ctx;
    if (storage.kv.get(IS_DELETED_KEY)) return { kind: "deleted" };
    try {
      const reply = storage.transactionSync(() =>
        withOpenDatabase(storage, (db) => db.answerSync(request)),
      );
      return { kind: "synced", reply };
    } catch (error) {
      const { code, message } = error as DbError;
      // Any other code is the server's fault.
      if (code === "invalid" || code === "version") {
        return { kind: "invalid-request", message };
      }
      throw error;
    }
  }

  /** `null` if it was never synced. */
  readDetails(): DatabaseDetails | null {
    return readFileDetails(this.ctx.storage.kv);
  }

  /** `null` if it was never synced. */
  readCollections(): Collection[] | null {
    if (!this.readDetails()) return null;
    return withOpenDatabase(this.ctx.storage, (db) =>
      db.collections().map((collection) => ({
        name: collection,
        recordCount: db.count(collection),
        records: db.query(collection, { limit: MAX_RECORDS_PER_COLLECTION }),
      })),
    );
  }

  /** For good, as a sync that's under way mustn't bring the data back. */
  async delete(): Promise<void> {
    const { storage } = this.ctx;
    await storage.deleteAll();
    storage.kv.put(IS_DELETED_KEY, true);
  }
}

function withOpenDatabase<Result>(
  { kv }: DurableObjectStorage,
  act: (db: Db) => Result,
): Result {
  const db = new Db(openDatabaseFile(kv));
  try {
    return act(db);
  } finally {
    db.close();
  }
}
