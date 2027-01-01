import type { Collection, User } from "@starling/contract";
import { createApi } from "./api/api";
import { findSignedInUser } from "./api/bearer-token";
import type { AllowedOrigins } from "./api/cors";
import type { HandleRequest } from "./api/handle-request";
import type { TrustProxy } from "./api/rate-limit";
import type { Store } from "./api/store";
import { findUser } from "./api/user-store";

export type StarlingOptions = {
  /** Holds the accounts and every user's databases, such as `sqlite({ path: "data" })`. */
  store: Store;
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
  /**
   * For the app's own routes: the user whose token the request carries as `Authorization: Bearer`,
   * or `null` if it carries none that's good. Counts as a use of the token, which keeps it alive.
   */
  authenticate: (req: Request) => User | null;
  /**
   * `null` if there's no such user or database. A private field holds what the user's device
   * encrypted, which Starling can't read.
   */
  readDatabase: (userId: string, name: string) => Promise<Collection[] | null>;
  /** Closes the store, so no request can be answered after this. */
  close: () => void;
};

const MIN_ADMIN_PASSWORD_LENGTH = 12;

export function createStarling({
  store,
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
  return {
    handle: createApi({
      store,
      adminPassword,
      secureCookie,
      trustProxy,
      allowedOrigins,
      dashboardName,
    }),
    authenticate: (req) => findSignedInUser(store.db, req.headers),
    readDatabase: async (userId, name) => {
      // The ID may become a path, so it has to be a user's.
      if (!findUser(store.db, userId)) return null;
      return store.userDatabases.read(userId, name);
    },
    close: () => store.close(),
  };
}
