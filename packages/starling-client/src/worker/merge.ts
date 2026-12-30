import type { Db, Tx } from "@byearlybird/starling-db";
import type { DatabaseDefinition } from "./database";
import { dbError } from "./error";
import type { Files } from "./files";
import { syncOverHttp, type SyncFetch } from "./http";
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
  files: Files,
  send: SyncFetch,
): Promise<void> {
  if (!definition)
    throw dbError(
      "invalid",
      `this device holds a database named "${database}", which isn't in \`databases\``,
    );
  const everything = await files.use(from, readAll);
  if (everything.every(({ records }) => records.length === 0)) return;

  const { privateFields = {} } = definition;
  const syncTarget = () =>
    syncOverHttp({
      use: (run) => files.use(to.file, run),
      url: to.sync.url,
      send,
    });
  await syncTarget();
  await files.use(to.file, (db) =>
    db.transaction((tx) =>
      addMissing(withPrivateFields(tx, privateFields, to.fieldKey), everything),
    ),
  );
  await syncTarget();
}

type Everything = ReturnType<typeof readAll>;

function readAll(db: Db) {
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
