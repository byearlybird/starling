import {
  DEFAULT_BASE_PATH,
  type BasePath,
  type User,
} from "@starling/contract";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { createApi } from "./api/api";
import { findSignedInUser } from "./api/bearer-token";
import type { AllowedOrigins } from "./api/cors";
import type { HandleRequest } from "./api/handle-request";
import type { TrustProxy } from "./api/rate-limit";
import { createUserDatabases } from "./api/user-databases";
import { openDatabase } from "./api/database";
import { answerDashboard, type ReadDashboardFile } from "./dashboard";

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
  /**
   * The path that `handle` is mounted at: `/backend` for a route of `/backend/*`, or `""` for the
   * root. Defaults to `/starling`.
   */
  basePath?: BasePath;
};

export type Starling = {
  /** Answers the API and the dashboard, at every path under `basePath`. */
  handle: HandleRequest;
  /**
   * For the app's own routes: the user whose token the request carries as `Authorization: Bearer`,
   * or `null` if it carries none that's good. Counts as a use of the token, which keeps it alive.
   */
  authenticate: (req: Request) => User | null;
  /** Closes the accounts' database, so no request can be answered after this. */
  close: () => void;
};

const MIN_ADMIN_PASSWORD_LENGTH = 12;
/** Only characters that need no escaping, as the dashboard's page is sent with the path in it. */
const BASE_PATH_PATTERN = /^(\/[A-Za-z0-9_-]+)*$/;

/** `createStarling`, given where the dashboard's files come from. */
export function createStarlingWith(
  readDashboardFile: ReadDashboardFile,
  {
    dataDir,
    adminPassword,
    secureCookie = true,
    trustProxy = null,
    allowedOrigins = "*",
    dashboardName = "Starling",
    basePath = DEFAULT_BASE_PATH,
  }: StarlingOptions,
): Starling {
  if (adminPassword.length < MIN_ADMIN_PASSWORD_LENGTH) {
    throw new Error(
      `Starling's admin password must be at least ${MIN_ADMIN_PASSWORD_LENGTH} characters`,
    );
  }
  if (!BASE_PATH_PATTERN.test(basePath)) {
    throw new Error(
      `Starling's basePath ${basePath} must be like /starling or /my/backend, or empty`,
    );
  }
  mkdirSync(dataDir, { recursive: true });
  const db = openDatabase(path.join(dataDir, "sync.sqlite"));
  const answerApi = createApi({
    db,
    userDatabases: createUserDatabases(path.join(dataDir, "users")),
    adminPassword,
    secureCookie,
    trustProxy,
    allowedOrigins,
    dashboardName,
    basePath,
  });
  return {
    handle: async (req, server) =>
      (await answerDashboard(readDashboardFile, basePath, req)) ??
      answerApi(req, server),
    authenticate: (req) => findSignedInUser(db, req.headers),
    close: () => db.close(),
  };
}
