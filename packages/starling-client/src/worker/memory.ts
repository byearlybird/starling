import { memory, type FileAdapter } from "@byearlybird/starling-db";
import type { DatabaseDefinition } from "./database";
import { host } from "./host";
import type { Port } from "./protocol";

/**
 * A worker's half without a worker, on databases in memory, for a `worker` option:
 * `worker: () => memoryWorker(databases)`. A file keeps what it held when it's closed and opened
 * again, as on disk. Nothing lasts past the page. Pass one `adapter` to several to have them share
 * files, as a browser's pages do.
 */
export function memoryWorker(
  databases: Record<string, DatabaseDefinition>,
  adapter: FileAdapter = memory(),
): Port {
  const channel = new MessageChannel();
  host(channel.port1 as unknown as Port, databases, adapter);
  return channel.port2 as unknown as Port;
}
