import { readdirSync } from "node:fs";
import path from "node:path";
import type { ReadDashboardFile } from "./dashboard";

// Beside this file in the published package, where `build.ts` puts them.
const FILES_DIR = path.join(import.meta.dir, "dashboard");

// Listed once, so a request can't name a file outside the directory.
const files = new Map(
  readdirSync(FILES_DIR).map((name) => [
    name,
    Bun.file(path.join(FILES_DIR, name)),
  ]),
);

export const readPrebuiltDashboardFile: ReadDashboardFile = async (name) =>
  files.get(name) ?? null;
