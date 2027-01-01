import { createApi } from "./api/api";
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
    close: () => store.close(),
  };
}
