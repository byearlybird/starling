import type { Collections, Tx } from "@byearlybird/starling-db";

/** What a query is given: a transaction without the operations that write. */
export type ReadTx<Schema extends Collections<Schema>> = Omit<
  Tx<Schema>,
  "insert" | "update" | "delete"
>;

type Functions<T> = Record<string, (tx: T, ...args: any[]) => unknown>;

/** A kind of database: what the page may read from it, and what the page may do to it. */
export type DatabaseDefinition<
  Queries extends Functions<any> = Functions<any>,
  Mutators extends Functions<any> = Functions<any>,
> = { queries: Queries; mutators: Mutators };

/**
 * Defines a kind of database, with the schema as the type argument:
 * `defineDatabase<{ tasks: Task }>()({ queries, mutators })`.
 * It is called twice because TypeScript can't take the schema as given and infer the queries and
 * mutators in one call.
 * The "Queries and mutators" section of the README beside this file says what they may do.
 */
export function defineDatabase<Schema extends Collections<Schema>>() {
  return <
    Queries extends Functions<ReadTx<Schema>>,
    Mutators extends Functions<Tx<Schema>>,
  >(
    definition: DatabaseDefinition<Queries, Mutators>,
  ) => definition;
}
