import type { Serve } from "bun";
import { mkdirSync } from "node:fs";
import { createApiRoutes } from "./api/api";
import dashboard from "./app/index.html";
import type { AllowedOrigins } from "./api/cors";
import type { TrustProxy } from "./api/rate-limit";
import { openDatabase } from "./api/user-store";

export type StarlingServerOptions = {
  /** Signs in to the dashboard. At least 12 characters. Changing it signs the admin out everywhere. */
  adminPassword: string;
  trustProxy: TrustProxy;
  allowedOrigins: AllowedOrigins;
  /** Where users and their databases are kept. Made if it's missing. */
  dataDir: string;
  /** Whether the dashboard's session cookie is sent over HTTPS only. Turn off only in development. */
  secureCookie: boolean;
  /** Shown in the dashboard and as the title of its pages, in place of "Starling". */
  dashboardName: string;
};

const MIN_ADMIN_PASSWORD_LENGTH = 12;

export type StarlingServer = {
  /** For `Bun.serve`: the API under `/api`, and the dashboard under `/admin`. */
  routes: Serve.Routes<undefined, string>;
};

/**
 * Starling, for an app's own server to host beside its pages:
 *
 * ```ts
 * const starling = createStarlingServer({
 *   adminPassword: "at least 12 characters",
 *   trustProxy: null,
 *   allowedOrigins: "*",
 *   dataDir: "data",
 *   secureCookie: true,
 *   dashboardName: "Starling",
 * });
 * Bun.serve({ routes: { "/*": index, ...starling.routes } });
 * ```
 */
export function createStarlingServer({
  dataDir,
  ...options
}: StarlingServerOptions): StarlingServer {
  if (options.adminPassword.length < MIN_ADMIN_PASSWORD_LENGTH) {
    throw new Error(
      `adminPassword must have at least ${MIN_ADMIN_PASSWORD_LENGTH} characters`,
    );
  }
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
