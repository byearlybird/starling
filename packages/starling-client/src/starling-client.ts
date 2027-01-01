import {
  DEFAULT_BASE_PATH,
  DatabaseNameSchema,
  syncPath,
  type BasePath,
} from "@starling/contract/paths";
import { createAccount, type Account } from "./account";
import { parsePath, pathOf, type DeviceFile } from "./device-file";
import { deriveFieldKey } from "./field-key";
import {
  readOrStartCopy,
  type AccountCopy,
  type AccountStorage,
  type SavedAccount,
  type SavedCopy,
} from "./saved-copy";
import { createWorkerClient, type Handle } from "./worker/client";
import type { DatabaseDefinition } from "./worker/database";
import { dbError } from "./worker/error";
import type { OpenOptions, Port, SyncStatus } from "./worker/protocol";

type Definitions = Record<string, DatabaseDefinition>;

/**
 * Names each database, on the device and in Starling: up to 64 lowercase letters, digits, `-` and
 * `_`. An opener takes one argument at most, such as an ID, so pass several values in an object. No
 * two databases may have the same name.
 */
export type Openers<Databases> = {
  // `any`, so that each opener names the type of its own argument.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [K in keyof Databases]: (arg?: any) => string;
};

export type StarlingClientOptions<Open> = {
  /** The public address of the app's own Starling, such as https://starling.example.com. Defaults to the page's own origin. */
  url?: string;
  /** Where that server mounts Starling: the `basePath` it gives `createStarling`. Defaults to `/starling`. */
  basePath?: BasePath;
  /** Starts the worker that calls `serve` with the same `databases`. */
  worker: () => Port;
  /** `client.open("project", id)` opens the database that `open.project(id)` names. */
  open: Open;
  /**
   * Keeps the user signed in. Defaults to `localStorage`. Files of a copy that isn't saved here are
   * deleted, so it has to last as long as the worker's files, and be shared by all who share them.
   */
  storage?: AccountStorage;
};

/** The databases of whoever is signed in, or what was made on this device if nobody is. */
export type Client<
  Databases extends Definitions,
  Open extends Openers<Databases> = Openers<Databases>,
> = {
  readonly databases: Databases;
  /**
   * Opens a database, which then syncs if someone is signed in. The handle can be used at once, as
   * its calls wait until the database is open. Opening one that's already open gives the same
   * handle, which closes when each `open` has closed. Every handle closes when the user signs in or
   * out, so open it again when `account` tells of a new session.
   */
  open<K extends keyof Databases & string>(
    database: K,
    ...arg: Parameters<Open[K]>
  ): Handle<Databases[K]>;
  /**
   * Deletes the file that `open` would open now from this browser, and closes it for everyone in this
   * tab who has it open. Does nothing if there's no such file. What was synced stays in Starling.
   */
  remove<K extends keyof Databases & string>(
    database: K,
    ...arg: Parameters<Open[K]>
  ): Promise<void>;
  /** The file that `open` would open now. */
  file<K extends keyof Databases & string>(
    database: K,
    ...arg: Parameters<Open[K]>
  ): string;
  /** The worst status of the open databases that sync. Show it as the app's status. */
  readonly status: SyncStatus;
  onStatus(listener: (status: SyncStatus) => void): () => void;
};

export type StarlingClient<
  Databases extends Definitions,
  Open extends Openers<Databases> = Openers<Databases>,
> = {
  client: Client<Databases, Open>;
  account: Account;
};

const POLL_MS = 5000;

/**
 * An app's side of Starling: its databases, which run in a worker and sync as whoever is signed in,
 * and the account that signs them in. Call it once per page.
 */
export function createStarlingClient<
  Databases extends Definitions,
  Open extends Openers<Databases>,
>(
  databases: Databases,
  {
    url = window.location.origin,
    basePath = DEFAULT_BASE_PATH,
    worker,
    open: openers,
    storage = localStorage,
  }: StarlingClientOptions<Open>,
): StarlingClient<Databases, Open> {
  const starlingUrl = new URL(url).origin + basePath;
  const { account, fetch, readShownCopy } = createAccount({
    url: starlingUrl,
    storage,
    databases: {
      closeAll: () => workerClient.closeAll(),
      merge: mergeAll,
      sync: syncAll,
      removeOldFiles,
    },
  });
  const workerClient = createWorkerClient(databases, { worker, fetch });
  void removeOldFiles();

  const syncUrl = (name: string) => starlingUrl + syncPath(name);

  const syncedOptions = (
    file: DeviceFile,
    account: SavedAccount,
  ): Required<OpenOptions> => ({
    file: pathOf(file),
    fieldKey: deriveFieldKey(account.accountKey, file.name),
    sync: { url: syncUrl(file.name), pollMs: POLL_MS },
  });

  const optionsOf = (file: DeviceFile, { account }: SavedCopy): OpenOptions =>
    account ? syncedOptions(file, account) : { file: pathOf(file) };

  function nameFile(database: string, arg: unknown[]): DeviceFile {
    const opener = (openers as Openers<Definitions>)[database];
    if (!opener) throw dbError("invalid", `no database is named "${database}"`);
    const name = DatabaseNameSchema.safeParse(opener(...arg));
    if (!name.success)
      throw dbError(
        "invalid",
        `"${database}": ${name.error.issues[0]?.message}`,
      );
    return { copyId: readShownCopy().copyId, database, name: name.data };
  }

  async function listFiles(): Promise<DeviceFile[]> {
    const paths = await workerClient.listFiles();
    return paths.map(parsePath).filter((file) => file !== null);
  }

  async function listCopy({ copyId }: SavedCopy): Promise<DeviceFile[]> {
    return (await listFiles()).filter((file) => file.copyId === copyId);
  }

  async function mergeAll(from: SavedCopy, to: AccountCopy): Promise<void> {
    const files = await listCopy(from);
    // Waits for them all even if one fails, as one still running would make its file again after
    // it's deleted.
    const merges = await Promise.allSettled(
      files.map((file) =>
        workerClient.mergeFile({
          database: file.database,
          from: pathOf(file),
          to: syncedOptions({ ...file, copyId: to.copyId }, to.account),
        }),
      ),
    );
    const failed = merges.find((merge) => merge.status === "rejected");
    if (failed) throw failed.reason;
  }

  async function syncAll(copy: SavedCopy): Promise<void> {
    const files = await listCopy(copy);
    await Promise.all(
      files.map(async (file) => {
        const db = workerClient.open(file.database, optionsOf(file, copy));
        await db.sync().finally(() => db.close());
      }),
    );
  }

  /** What's left by an error goes when the app next loads. */
  async function removeOldFiles(): Promise<void> {
    try {
      const files = await listFiles();
      // Read after listing. A copy is saved before it has files, so one that isn't saved by now is old.
      const { copyId, joiningCopyId } = readOrStartCopy(storage);
      const old = files.filter(
        (file) => file.copyId !== copyId && file.copyId !== joiningCopyId,
      );
      if (old.length > 0) await workerClient.removeFiles(old.map(pathOf));
    } catch (error) {
      console.warn("Couldn't delete old files", error);
    }
  }

  return {
    account,
    client: {
      databases,
      get status() {
        return workerClient.status;
      },
      onStatus: workerClient.onStatus,
      file: (database, ...arg) => pathOf(nameFile(database, arg)),
      remove: async (database, ...arg) =>
        workerClient.removeFiles([pathOf(nameFile(database, arg))]),
      open: (database, ...arg) =>
        workerClient.open(
          database,
          optionsOf(nameFile(database, arg), readShownCopy()),
        ),
    },
  };
}
