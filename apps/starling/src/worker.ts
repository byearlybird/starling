import { initSync } from "@byearlybird/starling-db/wasm";
import wasm from "@byearlybird/starling-db/starling-db_bg.wasm";
import { DurableObject, exports } from "cloudflare:workers";
import { createApi } from "./api/api";
import { createTables } from "./api/database";
import { readSettings } from "./settings";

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
    this.answer = createApi({ db: state.storage, ...readSettings({ ...env }) });
  }

  override fetch(req: Request): Promise<Response> {
    return this.answer(req);
  }
}

export default {
  fetch(req: Request): Promise<Response> {
    return exports.Starling.getByName("starling").fetch(req);
  },
};
