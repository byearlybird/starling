import { createApi } from "./api/api";
import type { HandleRequest } from "./api/handle-request";
import type { Store } from "./api/store";
import type { Settings } from "./settings";

export type StarlingOptions = Settings & {
  /** Holds the accounts and every user's databases, such as `sqlite({ path: "data" })`. */
  store: Store;
  /** Browsers drop Secure cookies on plain HTTP, so turn this off in development. */
  secureCookie: boolean;
};

export type Starling = {
  /** Answers every path under the contract's `API_PATH`. */
  handle: HandleRequest;
  /** Closes the store too, so no request can be answered after this. */
  close: () => void;
};

export function createStarling(options: StarlingOptions): Starling {
  return {
    handle: createApi(options),
    close: () => options.store.close(),
  };
}
