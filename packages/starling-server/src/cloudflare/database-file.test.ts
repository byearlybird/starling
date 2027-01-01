import type { SyncKvStorage } from "@cloudflare/workers-types";
import { checkFile } from "@byearlybird/starling-db/testing";
import { expect, test } from "bun:test";
import { openDatabaseFile } from "./database-file";

test("a file kept in chunks holds what was written, across their edges", () => {
  const stored = new Map<string, unknown>();
  const kv = {
    get: (key: string) => structuredClone(stored.get(key)),
    put: (key: string, value: unknown) =>
      void stored.set(key, structuredClone(value)),
  } as SyncKvStorage;

  const file = openDatabaseFile(kv);
  const written = checkFile(file, { steps: 300, span: 40_000 });
  file.close();
  expect(openDatabaseFile(kv).getSize()).toBe(written.length);
});
