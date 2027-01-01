// The package's build only reads what this file leads to, and an `import` can't lead to these types.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="./cloudflare-workers.d.ts" />
import type { DurableObjectState } from "@cloudflare/workers-types";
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
      return this.starling.handle(req, {
        // Cloudflare sets this header itself, so a client can't claim another address.
        remoteAddress: req.headers.get("cf-connecting-ip") ?? undefined,
      });
    }

    alarm(): Promise<void> {
      return deleteLeftDatabases(this.ctx.storage);
    }
  }

  return {
    StarlingAccounts,
    StarlingDatabase,
    handle: (req) => findAccounts().fetch(req),
  };
}
