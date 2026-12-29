import { open, sync } from "@byearlybird/starling-db";
import type { FileAdapter, HeldDb, Tx } from "@byearlybird/starling-db";
import type { DatabaseDefinition } from "./database";
import { dbError } from "./error";
import { httpExchange, type SyncFetch } from "./http";
import { withPrivateFields } from "./private-fields";
import type { MergeOptions } from "./protocol";

/**
 * Adds one database's records to another. Syncs the other first, to leave what it already holds or
 * has deleted elsewhere as it is, and again after, as the app may not open it for a while. Merging
 * again adds nothing.
 */
export async function mergeFile(
  { database, from, to }: MergeOptions,
  definition: DatabaseDefinition | undefined,
  adapter: FileAdapter,
  send: SyncFetch,
): Promise<void> {
  if (!definition)
    throw dbError(
      "invalid",
      `this device holds a database named "${database}", which isn't in \`databases\``,
    );
  const source = await open(from, { adapter });
  const everything = await source.use(readAll).finally(() => source.close());
  if (everything.every(({ records }) => records.length === 0)) return;

  const { privateFields = {} } = definition;
  const exchange = httpExchange(to.sync.url, send);
  const target = await open(to.file, { adapter });
  try {
    await sync(target, exchange);
    await target.use((db) =>
      db.transaction((tx) =>
        addMissing(withPrivateFields(tx, privateFields, to.fieldKey), everything),
      ),
    );
    await sync(target, exchange);
  } finally {
    await target.close();
  }
}

type Everything = ReturnType<typeof readAll>;

function readAll(db: HeldDb) {
  return db
    .collections()
    .map((collection) => ({ collection, records: db.query(collection) }));
}

function addMissing(tx: Tx, everything: Everything): void {
  for (const { collection, records } of everything) {
    const deletedIds = new Set(tx.deletedIds(collection));
    for (const { id, values } of records) {
      if (deletedIds.has(id) || tx.get(collection, id)) continue;
      tx.insert(collection, id, values);
    }
  }
}
