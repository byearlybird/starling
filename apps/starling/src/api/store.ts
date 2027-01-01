import type { SyncReply, SyncRequest } from "@byearlybird/starling-db";
import type { Collection, UserDatabase } from "@starling/contract";
import type { Database } from "./database";

/**
 * Where a Starling keeps everything. It's synchronous, as what the API checks, such as that a user
 * still exists, must hold until it has acted on it.
 */
export type Store = {
  /** The users, with their tokens and resets, in the tables that `openDatabase` makes. */
  db: Database;
  userDatabases: UserDatabases;
  /** Nothing can be read or written after this. */
  close: () => void;
};

/**
 * Each user's StarlingDB databases. IDs and names may become paths, so only pass the ID of a user
 * who exists, and to `answerSync` a name that the sync contract accepts.
 */
export type UserDatabases = {
  /** The first sync makes the database. */
  answerSync: (userId: string, name: string, request: SyncRequest) => SyncReply;
  /** Sorted by name. */
  list: (userId: string) => UserDatabase[];
  /** `null` if the user has no such database, whatever the name. */
  read: (userId: string, name: string) => Collection[] | null;
  /** Does nothing if the user has none. */
  deleteAll: (userId: string) => void;
};
