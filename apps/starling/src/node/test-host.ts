import { mkdtempSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll } from "vite-plus/test";
import type { Database } from "../api/database";
import { readSettings } from "../settings";
import { TEST_ENV } from "../test-env";
import { openStarling } from "./starling";

// What the tests of `api/` import as `#test-host` in Node. `cloudflare/test-host.ts` is the other.

const directory = mkdtempSync(path.join(tmpdir(), "starling-"));
afterAll(() => rmSync(directory, { recursive: true }));

const starling = openStarling(readSettings(TEST_ENV), directory);

export const { findSyncedDatabase } = starling;

export function fetchStarling(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  return starling.answer(new Request(input, init));
}

export async function withDatabase<Result>(
  act: (db: Database) => Result | Promise<Result>,
): Promise<Result> {
  return act(starling.db);
}

export function readStored(userId: string, name: string): Promise<string> {
  const file = path.join(directory, "users", userId, `${name}.starling`);
  return readFile(file, "utf8").catch(() => "");
}
