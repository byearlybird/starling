import {
  Db,
  initSync,
  type DbError,
  type SyncRequest,
} from "@byearlybird/starling-db/wasm";
import wasm from "@byearlybird/starling-db/starling-db_bg.wasm";
import type { Collection } from "@starling/contract";
import { DurableObject } from "cloudflare:workers";
import type { DatabaseDetails, SyncResult } from "../api/synced-database";
import { openDatabaseFile, readFileDetails } from "./database-file";

initSync({ module: wasm });

const MAX_RECORDS_PER_COLLECTION = 100;
const IS_DELETED_KEY = "isDeleted";

/** The core's `SyncedDatabase`, in a Durable Object of its own. */
export class SyncedDatabase extends DurableObject<Env> {
  answerSync(request: SyncRequest): SyncResult {
    const { storage } = this.ctx;
    if (storage.kv.get(IS_DELETED_KEY)) return { kind: "deleted" };
    try {
      const reply = storage.transactionSync(() =>
        this.withOpenDatabase((open) => open.answerSync(request)),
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

  readDetails(): DatabaseDetails | null {
    return readFileDetails(this.ctx.storage.kv);
  }

  readCollections(): Collection[] | null {
    if (!this.readDetails()) return null;
    return this.withOpenDatabase((open) =>
      open.collections().map((collection) => ({
        name: collection,
        recordCount: open.count(collection),
        records: open.query(collection, { limit: MAX_RECORDS_PER_COLLECTION }),
      })),
    );
  }

  async delete(): Promise<void> {
    await this.ctx.storage.deleteAll();
    this.ctx.storage.kv.put(IS_DELETED_KEY, true);
  }

  private withOpenDatabase<Result>(act: (open: Db) => Result): Result {
    const open = new Db(openDatabaseFile(this.ctx.storage.kv));
    try {
      return act(open);
    } finally {
      open.close();
    }
  }
}
