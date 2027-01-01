import type { SqlStorage } from "@cloudflare/workers-types";
import { Database as BunDatabase, type SQLQueryBindings } from "bun:sqlite";
import { createTables, type Database } from "./database";

/** What the server uses of a Durable Object's database, in Bun and in memory, so that tests are quick. */
export function openTestDatabase(): Database {
  const bunDb = new BunDatabase(":memory:", { strict: true });
  bunDb.run("PRAGMA foreign_keys = ON");

  const sql = {
    exec(query: string, ...bindings: SQLQueryBindings[]) {
      // Only `run` takes several statements at once.
      if (bindings.length === 0 && !/^\s*SELECT/.test(query)) {
        bunDb.run(query);
        return;
      }
      const rows = bunDb
        .query<Record<string, unknown>, SQLQueryBindings[]>(query)
        .all(...bindings)
        .map(withArrayBuffers);
      return {
        toArray: () => rows,
        one() {
          if (rows.length !== 1) throw new Error(`Found ${rows.length} rows`);
          return rows[0];
        },
      };
    },
  } as unknown as SqlStorage;

  createTables(sql);
  return { sql, transactionSync: (act) => bunDb.transaction(act)() };
}

/** A Durable Object gives these for a BLOB, where Bun gives a `Uint8Array`. */
function withArrayBuffers(row: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(row).map(([column, value]) => [
      column,
      value instanceof Uint8Array ? value.slice().buffer : value,
    ]),
  );
}
