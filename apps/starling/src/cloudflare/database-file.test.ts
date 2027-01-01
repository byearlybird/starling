import { checkFile } from "@byearlybird/starling-db/testing";
import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { expect, test } from "vite-plus/test";
import { openDatabaseFile } from "./database-file";

test("a file kept in chunks holds what was written, across their edges", () =>
  runInDurableObject(
    exports.SyncedDatabase.getByName("user/file"),
    (_, { storage: { kv } }) => {
      const file = openDatabaseFile(kv);
      const written = checkFile(file, { steps: 300, span: 40_000 });
      file.close();
      expect(openDatabaseFile(kv).getSize()).toBe(written.length);
    },
  ));
