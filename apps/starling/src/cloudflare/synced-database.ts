import { Db, initSync, type SyncRequest } from "@byearlybird/starling-db/wasm";
import wasm from "@byearlybird/starling-db/starling-db_bg.wasm";
import type { Collection } from "@starling/contract";
import { DurableObject } from "cloudflare:workers";
import {
  readCollections,
  toInvalidRequest,
  type DatabaseDetails,
  type SyncResult,
} from "../api/synced-database";
import { openDatabaseFile, readFileDetails } from "./database-file";

initSync({ module: wasm });

const IS_DELETED_KEY = "isDeleted";

/** Holds one of a user's databases, as `SyncedDatabase` in the core describes. */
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
      return toInvalidRequest(error);
    }
  }

  readDetails(): DatabaseDetails | null {
    return readFileDetails(this.ctx.storage.kv);
  }

  readCollections(): Collection[] | null {
    if (!this.readDetails()) return null;
    return this.withOpenDatabase(readCollections);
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
