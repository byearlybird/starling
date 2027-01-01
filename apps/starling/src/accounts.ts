import { DurableObject } from "cloudflare:workers";
import { createAccountsApi } from "./api/api";
import { findSignedInUser } from "./api/bearer-token";
import { createTables } from "./api/database";
import { addUserDatabase, deleteLeftDatabases } from "./api/user-databases";
import { readSettings } from "./settings";

const MINUTE_MS = 60 * 1000;

/**
 * Holds a Starling's users, and answers all of its API but syncs. There's only one, so nothing else
 * can change a user while a request is handled without an `await`.
 */
export class Accounts extends DurableObject<Env> {
  private readonly answer: (req: Request) => Promise<Response>;

  constructor(state: DurableObjectState, env: Env) {
    super(state, env);
    createTables(state.storage.sql);
    this.answer = createAccountsApi({
      db: state.storage,
      ...readSettings({ ...env }),
    });
  }

  override fetch(req: Request): Promise<Response> {
    return this.answer(req);
  }

  /**
   * Returns the ID of the token's user, or null if the token is no good. Keeps the database's name
   * before it has any data, so that deleting the user can't miss it.
   */
  authorizeSync(token: string, databaseName: string): string | null {
    const db = this.ctx.storage;
    const user = findSignedInUser(db, token);
    if (!user) return null;
    addUserDatabase(db, user.id, databaseName);
    return user.id;
  }

  /** Deleting a user sets this off. */
  override async alarm(): Promise<void> {
    const db = this.ctx.storage;
    const isDone = await deleteLeftDatabases(db);
    // Cloudflare would try a failed alarm only six more times.
    if (!isDone) await db.setAlarm(Date.now() + MINUTE_MS);
  }
}
