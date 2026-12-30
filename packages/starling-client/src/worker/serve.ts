import { browserFiles } from "./browser-files";
import type { DatabaseDefinition } from "./database";
import { host } from "./host";

/**
 * Answers the page's client for `databases`.
 * Pass the same definitions, under the same names, as the page passes to `createStarlingClient`.
 */
export function serve(databases: Record<string, DatabaseDefinition>): void {
  host(self, databases, browserFiles);
}
