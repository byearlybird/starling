import type { Collections, Tx } from "@byearlybird/starling-db";

/** What a query is given. */
export type ReadTx<Schema extends Collections<Schema>> = Omit<
  Tx<Schema>,
  "insert" | "update" | "delete"
>;

// `any` lets an app's functions take the arguments they like, and the worker call them.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Functions<T> = Record<string, (tx: T, ...args: any[]) => unknown>;

/** Whatever schema their transaction has. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyFunctions = Functions<any>;

/**
 * The fields of each collection to encrypt before they're stored. Whoever runs the server can read
 * every field not listed.
 */
export type PrivateFields<Schema extends Collections<Schema>> = {
  readonly [C in keyof Schema]?: readonly (keyof Schema[C] & string)[];
};

/** A kind of database: what the page may read from it, and what the page may do to it. */
export type DatabaseDefinition<
  Queries extends AnyFunctions = AnyFunctions,
  Mutators extends AnyFunctions = AnyFunctions,
> = {
  queries: Queries;
  mutators: Mutators;
  privateFields?: Readonly<Record<string, readonly string[] | undefined>>;
};

/**
 * Defines a kind of database, with the schema as the type argument:
 * `defineDatabase<{ tasks: Task }>()({ queries, mutators })`.
 * It is called twice because TypeScript can't take the schema as given and infer the queries and
 * mutators in one call.
 * Queries and mutators see the fields in `privateFields` as they were written, and only what's stored
 * is encrypted. They can't filter or sort by one.
 * What they may do: https://github.com/byearlybird/starling/blob/main/packages/starling-client/src/worker/README.md
 * (Queries and mutators).
 */
export function defineDatabase<Schema extends Collections<Schema>>() {
  return <
    Queries extends Functions<ReadTx<Schema>>,
    Mutators extends Functions<Tx<Schema>>,
  >(
    // Not `DatabaseDefinition`, whose `privateFields` takes any name: a misspelled one would leave
    // its field unencrypted.
    definition: {
      queries: Queries;
      mutators: Mutators;
      privateFields?: PrivateFields<Schema>;
    },
  ): DatabaseDefinition<Queries, Mutators> => definition;
}
