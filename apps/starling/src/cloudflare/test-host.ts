import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import type { Database } from "../api/database";
import { findAccounts, findSyncedDatabase } from "./objects";

export { findSyncedDatabase };

export function fetchStarling(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  return exports.default.fetch(input, init);
}

/** Runs inside the accounts' Durable Object, the only place where their database can be used. */
export function withDatabase<Result>(
  act: (db: Database) => Result | Promise<Result>,
): Promise<Result> {
  return runInDurableObject(findAccounts(), (_, { storage }) => act(storage));
}

/** All that Starling holds of a user's database, as text. Empty once it's deleted. */
export function readStored(userId: string, name: string): Promise<string> {
  return runInDurableObject(
    exports.SyncedDatabase.getByName(`${userId}/${name}`),
    (_, { storage }) => {
      const chunks = storage.kv.list<Uint8Array<ArrayBuffer>>({
        prefix: "chunk:",
      });
      return new Blob([...chunks].map(([, bytes]) => bytes)).text();
    },
  );
}
