import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import type { Database } from "./database";

/** The test file's own Starling, which the Worker answers from too. */
export const starling = exports.Starling.getByName("starling");

/** Calls the Worker, as a browser would. */
export function fetchStarling(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  return exports.default.fetch(new Request(input, init));
}

/** Runs inside Starling's Durable Object, the only place where its database can be used. */
export function withDatabase<Result>(
  act: (db: Database) => Result | Promise<Result>,
): Promise<Result> {
  return runInDurableObject(starling, (_, { storage }) => act(storage));
}
