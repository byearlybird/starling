import { opfs } from "@byearlybird/starling-db";
import type { DatabaseDefinition } from "./database";
import { host } from "./host";
import type { Port } from "./protocol";

/**
 * Answers the page's client for `databases`.
 * Pass the same definitions, under the same names, as the page passes to `createStarlingClient`.
 */
export function serve(databases: Record<string, DatabaseDefinition>) {
  host(self as unknown as Port, databases, opfs());
}
