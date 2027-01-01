import type { SyncReply, SyncRequest } from "@byearlybird/starling-db";
import type { Collection, UserDatabase } from "@starling/contract";

export type Store = {
  /**
   * Has the tables of `CREATE_TABLES`. Synchronous, so that what the API checks, such as that a user
   * exists, holds until it has acted on it.
   */
  db: Database;
  userDatabases: UserDatabases;
  close: () => void;
};

export type SqlValue = string | number | null;

/** SQLite, with each `?` in the SQL filled by the next of `params`. */
export type Database = {
  get: <Row>(sql: string, ...params: SqlValue[]) => Row | null;
  all: <Row>(sql: string, ...params: SqlValue[]) => Row[];
  /** `changes` counts rows of the table only, not of its indexes or those a cascade deletes. */
  run: (sql: string, ...params: SqlValue[]) => { changes: number };
  /** Undoes everything `act` did if it throws. */
  transaction: <Result>(act: () => Result) => Result;
};

export type SyncResult =
  | { kind: "synced"; reply: SyncReply }
  | { kind: "invalid-request"; message: string }
  /** The user was deleted while the sync was under way. */
  | { kind: "deleted" };

/**
 * IDs and names may become paths, so only pass the ID of a user who exists, and to `answerSync` a
 * name that the sync contract accepts.
 */
export type UserDatabases = {
  /**
   * The first sync makes the database. One that's under way during `deleteAll` mustn't bring the
   * database back.
   */
  answerSync: (
    userId: string,
    name: string,
    request: SyncRequest,
  ) => Promise<SyncResult>;
  /** Sorted by name. */
  list: (userId: string) => Promise<UserDatabase[]>;
  /** `null` if the user has no such database, whatever the name. */
  read: (userId: string, name: string) => Promise<Collection[] | null>;
  /** Called in the same moment as the user is deleted, so it's synchronous. */
  deleteAll: (userId: string) => void;
};
