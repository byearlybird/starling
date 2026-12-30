import { openMemory, type Db } from "@byearlybird/starling-db";
import type { DatabaseDefinition } from "./database";
import type { Files } from "./files";
import { host } from "./host";
import type { Port } from "./protocol";

export type { Files } from "./files";

export function memoryFiles(): Files {
  const databases = new Map<string, Promise<Db>>();
  return {
    async use(file, run) {
      const db = databases.get(file) ?? openMemory();
      databases.set(file, db);
      return run(await db);
    },
    list: async () => [...databases.keys()],
    remove: async (file) => void databases.delete(file),
  };
}

/**
 * A worker's half without a worker, on databases in memory, for a `worker` option:
 * `worker: () => memoryWorker(databases)`. A file keeps what it held when it's closed and opened
 * again, as on disk. Nothing lasts past the page. Pass the same `files` to several to have them share
 * files, as a browser's pages do.
 */
export function memoryWorker(
  databases: Record<string, DatabaseDefinition>,
  files: Files = memoryFiles(),
): Port {
  const channel = new MessageChannel();
  host(channel.port1 as unknown as Port, databases, files);
  return channel.port2 as unknown as Port;
}
