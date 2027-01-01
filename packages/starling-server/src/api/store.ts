import type { SyncReply, SyncRequest } from "@byearlybird/starling-db";
import type { Collection, UserDatabase } from "@starling/contract";

export type Store = {
  /**
   * Has the tables of `CREATE_TABLES`. Synchronous, as what the API checks, such as that a user still
   * exists, must hold until it has acted on it.
   */
  db: Database;
  userDatabases: UserDatabases;
  close: () => void;
};

export type SqlValue = string | number | null;

/** SQLite, with each `?` in the SQL filled by the next of `params`. */
export type Database = {
  /** The first row, or `null` if there is none. */
  get: <Row>(sql: string, ...params: SqlValue[]) => Row | null;
  all: <Row>(sql: string, ...params: SqlValue[]) => Row[];
  /** `changes` counts rows of the table only, not of its indexes or those a cascade deletes. */
  run: (sql: string, ...params: SqlValue[]) => { changes: number };
  /** Undoes everything `act` did if it throws. */
  transaction: <Result>(act: () => Result) => Result;
};

/** Databases kept in the same process answer at once, and those kept elsewhere later. */
type MaybePromise<Value> = Value | Promise<Value>;

export type SyncResult =
  | { kind: "synced"; reply: SyncReply }
  | { kind: "invalid-request"; message: string };

/**
 * IDs and names may become paths, so only pass the ID of a user who exists, and to `answerSync` a
 * name that the sync contract accepts.
 */
export type UserDatabases = {
  /**
   * The first sync makes the database. Called as soon as the user is known to exist, so a store that
   * answers later must see to it that a sync can't bring back what `deleteAll` has deleted.
   */
  answerSync: (
    userId: string,
    name: string,
    request: SyncRequest,
  ) => MaybePromise<SyncResult>;
  /** Sorted by name. */
  list: (userId: string) => MaybePromise<UserDatabase[]>;
  /** `null` if the user has no such database, whatever the name. */
  read: (userId: string, name: string) => MaybePromise<Collection[] | null>;
  /** Does nothing if the user has none. Synchronous, so the user can be deleted at the same moment. */
  deleteAll: (userId: string) => void;
};
