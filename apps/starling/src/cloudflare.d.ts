// In place of all of @cloudflare/workers-types, whose globals clash with the browser's and Bun's.

declare module "cloudflare:workers" {
  import type { DurableObjectState } from "@cloudflare/workers-types";

  export abstract class DurableObject<Env> {
    protected ctx: DurableObjectState;
    protected env: Env;
    constructor(ctx: DurableObjectState, env: Env);
    fetch?(req: Request): Response | Promise<Response>;
  }
}

declare module "*.wasm" {
  const module: WebAssembly.Module;
  export default module;
}
