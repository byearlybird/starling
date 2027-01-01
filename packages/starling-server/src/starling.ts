import type { User } from "@starling/contract";
import { createApi } from "./api/api";
import { findSignedInUser } from "./api/bearer-token";
import type { AllowedOrigins } from "./api/cors";
import type { HandleRequest } from "./api/handle-request";
import type { TrustProxy } from "./api/rate-limit";
import type { Store } from "./api/store";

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
  // The one place that ties syncing to Starling's own accounts.
  const authenticate = (headers: Headers) =>
    findSignedInUser(store.db, headers);
  return {
    handle: createApi({
      store,
      authenticate,
      adminPassword,
      secureCookie,
      trustProxy,
      allowedOrigins,
      dashboardName,
    }),
    authenticate: (req) => authenticate(req.headers),
    close: () => store.close(),
  };
}
