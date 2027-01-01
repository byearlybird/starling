import type { Database } from "./database";
import type { UserDatabases } from "./user-databases";

/** A Starling to test, which `#test-host` runs on the host that the tests are run for. */
export type TestHost = {
  fetchStarling: (
    input: RequestInfo | URL,
    init?: RequestInit,
  ) => Promise<Response>;
  /** Runs `act` with the accounts that `fetchStarling` answers from. */
  withDatabase: <Result>(
    act: (db: Database) => Result | Promise<Result>,
  ) => Promise<Result>;
  userDatabases: UserDatabases;
  /** All that's stored of a user's database, as text. Empty once it's deleted. */
  readStored: (userId: string, name: string) => Promise<string>;
};
