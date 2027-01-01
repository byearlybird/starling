import { mkdirSync } from "node:fs";
import path from "node:path";
import { createApi } from "./api/api";
import type { AllowedOrigins } from "./api/cors";
import type { HandleRequest } from "./api/handle-request";
import type { TrustProxy } from "./api/rate-limit";
import { createUserDatabases } from "./api/user-databases";
import { openDatabase } from "./api/database";

export type StarlingOptions = {
  /** A directory, made if missing, that holds the accounts and every user's databases. */
  dataDir: string;
  /** Signs in to the dashboard. At least 12 characters. Changing it signs the admin out everywhere. */
  adminPassword: string;
  /** Browsers drop Secure cookies on plain HTTP, so turn this off in development. Defaults to true. */
  secureCookie?: boolean;
  /** Defaults to `null`, for no proxy. */
  trustProxy?: TrustProxy;
  /** Defaults to `"*"`. */
  allowedOrigins?: AllowedOrigins;
  /** Shown in the dashboard and as the title of its pages. Defaults to "Starling". */
  dashboardName?: string;
};

export type Starling = {
  /** Answers every path under `/api`. */
  handle: HandleRequest;
  /** Closes the accounts' database, so no request can be answered after this. */
  close: () => void;
};

const MIN_ADMIN_PASSWORD_LENGTH = 12;

export function createStarling({
  dataDir,
  adminPassword,
  secureCookie = true,
  trustProxy = null,
  allowedOrigins = "*",
  dashboardName = "Starling",
}: StarlingOptions): Starling {
  if (adminPassword.length < MIN_ADMIN_PASSWORD_LENGTH) {
    throw new Error(
      `Starling's admin password must be at least ${MIN_ADMIN_PASSWORD_LENGTH} characters`,
    );
  }
  mkdirSync(dataDir, { recursive: true });
  const db = openDatabase(path.join(dataDir, "sync.sqlite"));
  return {
    handle: createApi({
      db,
      userDatabases: createUserDatabases(path.join(dataDir, "users")),
      adminPassword,
      secureCookie,
      trustProxy,
      allowedOrigins,
      dashboardName,
    }),
    close: () => db.close(),
  };
}
