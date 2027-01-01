import { checkFile } from "@byearlybird/starling-db/testing";
import { runInDurableObject } from "cloudflare:test";
import { expect, test } from "vite-plus/test";
import { openDatabaseFile } from "./database-file";
import { findSyncedDatabase } from "./user-databases";

test("a file kept in chunks holds what was written, across their edges", () =>
  runInDurableObject(
    findSyncedDatabase("user", "file"),
    (_, { storage: { kv } }) => {
      const file = openDatabaseFile(kv);
      const written = checkFile(file, { steps: 300, span: 40_000 });
      file.close();
      expect(openDatabaseFile(kv).getSize()).toBe(written.length);
    },
  ));
