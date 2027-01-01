import { DurableObject } from "cloudflare:workers";
import { createAccountsApi, type AccountsApi } from "../api/api";
import { createTables, type Database } from "../api/database";
import { authorizeSync, deleteLeftDatabases } from "../api/user-databases";
import { readSettings } from "../settings";
import { toDatabase } from "./accounts-database";
import { userDatabases } from "./user-databases";

const MINUTE_MS = 60 * 1000;

/**
 * Holds a Starling's users, and answers all of its API but syncs. There's only one, so nothing else
 * can change a user while a request is handled without an `await`.
 */
export class Accounts extends DurableObject<Env> {
  private readonly db: Database;
  private readonly answer: AccountsApi;

  constructor(state: DurableObjectState, env: Env) {
    super(state, env);
    this.db = toDatabase(state.storage);
    createTables(this.db);
    this.answer = createAccountsApi({
      db: this.db,
      userDatabases,
      deleteLeftDatabasesSoon: () => void state.storage.setAlarm(Date.now()),
      ...readSettings(env),
    });
  }

  override fetch(req: Request): Promise<Response> {
    // Cloudflare sets this header itself, so a client can't claim another address.
    return this.answer(req, req.headers.get("cf-connecting-ip") ?? "unknown");
  }

  authorizeSync(token: string, databaseName: string): string | null {
    return authorizeSync(this.db, token, databaseName);
  }

  /** Deleting a user sets this off. */
  override async alarm(): Promise<void> {
    const isDone = await deleteLeftDatabases(this.db, userDatabases);
    // Cloudflare would try a failed alarm only six more times.
    if (!isDone) await this.ctx.storage.setAlarm(Date.now() + MINUTE_MS);
  }
}
