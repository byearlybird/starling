// The package's build only reads what this file leads to, and an `import` can't lead to these types.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="./cloudflare-workers.d.ts" />
import type { DurableObjectState } from "@cloudflare/workers-types";
import type { Collection, User } from "@starling/contract";
import { DurableObject } from "cloudflare:workers";
import {
  createStarling,
  type Starling,
  type StarlingOptions,
} from "../starling";
import { createDurableStore, deleteLeftDatabases } from "./durable-store";
import { findAccounts } from "./objects";
import { StarlingDatabase } from "./starling-database";

export type CloudflareStarlingOptions = Omit<
  StarlingOptions,
  "store" | "trustProxy"
>;

/** Only to export, as Cloudflare makes the objects. */
type DurableObjectClass = new (state: never, env: never) => object;

export type CloudflareStarling = {
  /** Export both from the Worker under these names, as SQLite Durable Objects. */
  StarlingAccounts: DurableObjectClass;
  StarlingDatabase: DurableObjectClass;
  /** Answers every path under `/api`. */
  handle: (req: Request) => Promise<Response>;
  /** As `Starling`'s, but each asks the accounts' object. */
  authenticate: (req: Request) => Promise<User | null>;
  readDatabase: (userId: string, name: string) => Promise<Collection[] | null>;
};

/** Starling in an app's Worker. Each of its objects reads the options from its own `env`. */
export function defineStarling<Env>(
  readOptions: (env: Env) => CloudflareStarlingOptions,
): CloudflareStarling {
  /** Holds the accounts, and answers the whole API beside them. */
  class StarlingAccounts extends DurableObject<Env> {
    private readonly starling: Starling;

    constructor(state: DurableObjectState, env: Env) {
      super(state, env);
      this.starling = createStarling({
        ...readOptions(env),
        store: createDurableStore(state.storage),
      });
    }

    fetch(req: Request): Promise<Response> {
      // Cloudflare sets this header itself, so a client can't claim another address.
      const address = req.headers.get("cf-connecting-ip");
      return this.starling.handle(req, {
        requestIP: () => (address === null ? null : { address }),
      });
    }

    /** Takes the header alone, as a request sent here could no longer be read by the Worker. */
    authenticate(authorization: string | null): User | null {
      const headers = authorization === null ? undefined : { authorization };
      return this.starling.authenticate(
        new Request("https://starling", { headers }),
      );
    }

    readDatabase(userId: string, name: string): Promise<Collection[] | null> {
      return this.starling.readDatabase(userId, name);
    }

    alarm(): Promise<void> {
      return deleteLeftDatabases(this.ctx.storage);
    }
  }

  return {
    StarlingAccounts,
    StarlingDatabase,
    handle: (req) => findAccounts().fetch(req),
    authenticate: (req) =>
      findAccounts().authenticate(req.headers.get("authorization")),
    readDatabase: (userId, name) => findAccounts().readDatabase(userId, name),
  };
}
