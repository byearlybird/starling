import type { Serve } from "bun";
import { mkdirSync } from "node:fs";
import { createApiRoutes } from "./api";
import dashboard from "./index.html";
import type { Settings } from "./settings";
import { openDatabase } from "./user-store";

export { readSettings, type Settings } from "./settings";

export type StarlingServerOptions = Settings & {
  /** Where users and their databases are kept. Made if it's missing. */
  dataDir: string;
  /** Whether the dashboard's session cookie is sent over HTTPS only. Turn off only in development. */
  secureCookie: boolean;
};

export type StarlingServer = {
  /** For `Bun.serve`: the API under `/api`, and the dashboard under `/admin`. */
  routes: Serve.Routes<undefined, string>;
};

/**
 * Sync, for an app's own server to host beside its pages:
 *
 * ```ts
 * const starling = createStarlingServer({
 *   ...readSettings(process.env),
 *   dataDir: "data",
 *   secureCookie: true,
 * });
 * Bun.serve({ routes: { "/*": index, ...starling.routes } });
 * ```
 */
export function createStarlingServer({
  dataDir,
  ...options
}: StarlingServerOptions): StarlingServer {
  mkdirSync(dataDir, { recursive: true });
  return {
    routes: {
      "/admin": dashboard,
      "/admin/*": dashboard,
      ...createApiRoutes({
        ...options,
        db: openDatabase(`${dataDir}/sync.sqlite`),
        usersDir: `${dataDir}/users`,
      }),
    },
  };
}
