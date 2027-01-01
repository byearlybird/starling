import { initSync } from "@byearlybird/starling-db/wasm";
import wasm from "@byearlybird/starling-db/starling-db_bg.wasm";
import type { DurableObjectState } from "@cloudflare/workers-types";
import { API_PATH } from "@starling/contract";
import { DurableObject } from "cloudflare:workers";
import { createApi } from "./api/api";
import { createTables } from "./api/database";
import { readSettings } from "./settings";

type Fetcher = { fetch(req: Request): Promise<Response> };

/** Its bindings in `wrangler.jsonc`, and the settings. */
type Env = Record<string, unknown> & {
  ASSETS: Fetcher;
  STARLING: { getByName(name: string): Fetcher };
};

initSync({ module: wasm });

/**
 * Holds all of a Starling's data and answers its API. There's only one, so nothing else can change
 * the data while a request is handled without an `await`.
 */
export class Starling extends DurableObject<Env> {
  private readonly answer: (req: Request) => Promise<Response>;

  constructor(state: DurableObjectState, env: Env) {
    super(state, env);
    createTables(state.storage.sql);
    this.answer = createApi({ db: state.storage, ...readSettings(env) });
  }

  override fetch(req: Request): Promise<Response> {
    return this.answer(req);
  }
}

/** Cloudflare only asks this for what isn't one of the dashboard's files. */
export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(req.url);
    if (pathname.startsWith(`${API_PATH}/`)) {
      return env.STARLING.getByName("starling").fetch(req);
    }
    // All of its pages are this one, whose router reads the path.
    const isDashboardPage = /^\/admin(\/|$)/.test(pathname);
    if (isDashboardPage) {
      return env.ASSETS.fetch(new Request(new URL("/dashboard.html", req.url)));
    }
    return new Response("Not found", { status: 404 });
  },
};
