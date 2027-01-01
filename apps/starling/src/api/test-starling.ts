import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { createChunkTable } from "./database-file";
import { findAccounts } from "../find-accounts";
import type { Database } from "./database";
import { findSyncedDatabase } from "./user-databases";

/** The test file's own accounts, which the Worker answers from too. */
export const accounts = findAccounts();

/** Calls the Worker, as a browser would. */
export function fetchStarling(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  return exports.default.fetch(new Request(input, init));
}

/** Runs inside the accounts' Durable Object, the only place where their database can be used. */
export function withDatabase<Result>(
  act: (db: Database) => Result | Promise<Result>,
): Promise<Result> {
  return runInDurableObject(accounts, (_, { storage }) => act(storage));
}

/** All that Starling holds of a user's database, as text. Empty once it's deleted. */
export function readStored(userId: string, name: string): Promise<string> {
  return runInDurableObject(
    findSyncedDatabase(userId, name),
    (_, { storage }) => {
      // Deleting the data deletes the table.
      createChunkTable(storage.sql);
      const chunks = storage.sql
        .exec<{ bytes: ArrayBuffer }>(
          "SELECT bytes FROM chunks ORDER BY position",
        )
        .toArray();
      return new Blob(chunks.map((chunk) => chunk.bytes)).text();
    },
  );
}
