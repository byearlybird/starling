import { mkdirSync } from "node:fs";
import path from "node:path";
import { createApi } from "./api/api";
import { openDatabase } from "./api/database";
import type { HandleRequest } from "./api/handle-request";
import type { Settings } from "./settings";

export type StarlingOptions = Settings & {
  /** Holds the accounts and every user's databases. Made if it's missing. */
  dataDir: string;
  /** Browsers drop Secure cookies on plain HTTP, so turn this off in development. */
  secureCookie: boolean;
};

export type Starling = {
  /** Answers every path under the contract's `API_PATH`. */
  handle: HandleRequest;
  /** Closes the accounts' database, so no request can be answered after it. */
  close: () => void;
};

export function createStarling({
  dataDir,
  ...options
}: StarlingOptions): Starling {
  mkdirSync(dataDir, { recursive: true });
  const db = openDatabase(path.join(dataDir, "sync.sqlite"));
  return {
    handle: createApi({
      ...options,
      db,
      usersDir: path.join(dataDir, "users"),
    }),
    close: () => db.close(),
  };
}
