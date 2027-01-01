export type SqlValue = string | number | Uint8Array | null;

/**
 * SQLite, with each `?` in the SQL filled by the next of `params`. Synchronous, as what the API
 * checks, such as that a user still exists, must hold until it has acted on it.
 */
export type Database = {
  /** The first row, or `null` if there is none. */
  get: <Row>(sql: string, ...params: SqlValue[]) => Row | null;
  all: <Row>(sql: string, ...params: SqlValue[]) => Row[];
  /** `changes` counts rows of the table only, not of its indexes or those a cascade deletes. */
  run: (sql: string, ...params: SqlValue[]) => { changes: number };
  /** Undoes everything `act` did if it throws. */
  transaction: <Result>(act: () => Result) => Result;
};
