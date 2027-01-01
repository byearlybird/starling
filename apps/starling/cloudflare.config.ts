import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/cloudflare/worker.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "starling",
    entrypoint,
    compatibilityDate: "2026-12-17",
    // The dashboard is every page that isn't a file or the API.
    assets: {
      notFoundHandling: "single-page-application",
      // Not the contract's `API_PATH`, as importing it here stops `vp dev` from starting.
      runWorkerFirst: ["/api/*"],
    },
    exports: {
      Accounts: exports.durableObject({ storage: "sqlite" }),
      SyncedDatabase: exports.durableObject({ storage: "sqlite" }),
    },
    // Only these are read from .env, and a deploy fails if one was never set.
    env: {
      ADMIN_PASSWORD: bindings.secret(),
      ALLOWED_ORIGINS: bindings.secret(),
      DASHBOARD_NAME: bindings.secret(),
    },
    observability: { enabled: true },
  },
});
