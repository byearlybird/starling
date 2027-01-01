import { mkdtempSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll } from "vite-plus/test";
import type { TestHost } from "../api/test-host";
import { readSettings } from "../settings";
import { TEST_ENV } from "../test-env";
import { openStarling } from "./starling";

const directory = mkdtempSync(path.join(tmpdir(), "starling-"));
afterAll(() => rmSync(directory, { recursive: true }));

const { answer, db, userDatabases } = openStarling(
  readSettings(TEST_ENV),
  directory,
);

export const host: TestHost = {
  fetchStarling: (input, init) =>
    answer(new Request(input, init), "203.0.113.7"),
  withDatabase: async (act) => act(db),
  userDatabases,
  readStored: (userId, name) =>
    readFile(
      path.join(directory, "users", userId, `${name}.starling`),
      "utf8",
    ).catch(() => ""),
};
