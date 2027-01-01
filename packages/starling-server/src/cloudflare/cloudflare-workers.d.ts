// Only what's used here, as Cloudflare's own declarations are global and clash with Bun's.
declare module "cloudflare:workers" {
  import type { DurableObjectState } from "@cloudflare/workers-types";

  export abstract class DurableObject<Env = unknown> {
    protected ctx: DurableObjectState;
    protected env: Env;
    constructor(ctx: DurableObjectState, env: Env);
  }

  export const exports: unknown;
}

declare module "*.wasm" {
  const wasm: WebAssembly.Module;
  export default wasm;
}
