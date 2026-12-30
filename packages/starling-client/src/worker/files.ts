import type { Db } from "@byearlybird/starling-db";

export type Files = {
  /**
   * Creates `file` if it isn't there. Nobody else has it until `run` returns, when the database is
   * closed. So `run` must not be async.
   */
  use<R>(file: string, run: (db: Db) => R): Promise<R>;
  /** In no order. */
  list(): Promise<string[]>;
  /** Deletes `file`, after the calls to `use` already made. Does nothing if it isn't there. */
  remove(file: string): Promise<void>;
};
