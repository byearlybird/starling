import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createStarlingServer } from "./index";

const dataDir = mkdtempSync(path.join(tmpdir(), "starling-server-"));
afterAll(() => rmSync(dataDir, { recursive: true }));

const createWith = (adminPassword: string) =>
  createStarlingServer({
    adminPassword,
    trustProxy: null,
    allowedOrigins: "*",
    dataDir,
    secureCookie: true,
    dashboardName: "Starling",
  });

test("refuses an admin password that's too short to protect the dashboard", () => {
  const refusal = "adminPassword must have at least 12 characters";
  expect(() => createWith("")).toThrow(refusal);
  expect(() => createWith("elevenchars")).toThrow(refusal);
  expect(() => createWith("twelve chars")).not.toThrow();
});
