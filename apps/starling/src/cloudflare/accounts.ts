import { DurableObject } from "cloudflare:workers";
import { createAccountsApi } from "../api/api";
import { CREATE_TABLES } from "../api/database";
import { authorizeSync, onAlarm } from "../api/user-databases";
import { readSettings } from "../settings";
import { findSyncedDatabase } from "./objects";

/**
 * Holds a Starling's users, and answers all of its API but syncs. There's only one, so nothing else
 * can change a user while a request is handled without an `await`.
 */
export class Accounts extends DurableObject<Env> {
  private readonly answer: (req: Request) => Promise<Response>;

  constructor(state: DurableObjectState, env: Env) {
    super(state, env);
    state.storage.sql.exec(CREATE_TABLES);
    this.answer = createAccountsApi({
      db: state.storage,
      findSyncedDatabase,
      // Cloudflare sets this header itself, so a client can't claim another address.
      readClientAddress: (req) => req.headers.get("cf-connecting-ip"),
      ...readSettings(env),
    });
  }

  override fetch(req: Request): Promise<Response> {
    return this.answer(req);
  }

  authorizeSync(token: string, databaseName: string): string | null {
    return authorizeSync(this.ctx.storage, token, databaseName);
  }

  override alarm(): Promise<void> {
    return onAlarm(this.ctx.storage, findSyncedDatabase);
  }
}
