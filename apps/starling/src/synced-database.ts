import {
  Db,
  initSync,
  type DbError,
  type SyncReply,
  type SyncRequest,
} from "@byearlybird/starling-db/wasm";
import wasm from "@byearlybird/starling-db/starling-db_bg.wasm";
import type { Collection } from "@starling/contract";
import { DurableObject } from "cloudflare:workers";
import {
  createChunkTable,
  openDatabaseFile,
  readFileDetails,
  type FileDetails,
} from "./api/database-file";

initSync({ module: wasm });

const MAX_RECORDS_PER_COLLECTION = 100;
const IS_DELETED_KEY = "isDeleted";

type SyncResult =
  | { kind: "synced"; reply: SyncReply }
  | { kind: "invalid-request"; message: string }
  | { kind: "deleted" };

/** Holds one of a user's StarlingDB databases. Their first sync makes it. */
export class SyncedDatabase extends DurableObject<Env> {
  constructor(state: DurableObjectState, env: Env) {
    super(state, env);
    createChunkTable(state.storage.sql);
  }

  /** A sync that fails changes nothing. */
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

  readDetails(): FileDetails | null {
    return readFileDetails(this.ctx.storage);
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

  /** For good: a sync that was on its way when the user was deleted mustn't bring the data back. */
  async delete(): Promise<void> {
    await this.ctx.storage.deleteAll();
    this.ctx.storage.kv.put(IS_DELETED_KEY, true);
  }

  private withOpenDatabase<Result>(act: (open: Db) => Result): Result {
    const open = new Db(openDatabaseFile(this.ctx.storage));
    try {
      return act(open);
    } finally {
      open.close();
    }
  }
}
