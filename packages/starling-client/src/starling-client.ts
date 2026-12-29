import {
  createAccount,
  type Account,
  type AccountOptions,
  type SyncedFile,
} from "./account";
import type { DataTarget } from "./data-target";
import { createClient, type Client, type Handle } from "./worker/client";
import type { DatabaseDefinition } from "./worker/database";
import type { OpenOptions, Port } from "./worker/protocol";

type Definitions = Record<string, DatabaseDefinition>;

/** Each database is opened for whoever's files it should show: `client.open("notes", target)`. */
type TargetOpeners<Databases> = {
  [K in keyof Databases]: (target: DataTarget) => OpenOptions;
};

/** One user's databases, each under its name in `databases`. */
export type Handles<Databases extends Definitions> = {
  [K in keyof Databases]: Handle<Databases[K]>;
};

export type StarlingClientOptions<Databases extends Definitions> = Omit<
  AccountOptions,
  "url"
> & {
  /** The public address of the app's own Starling, such as https://starling.example.com. Defaults to the page's own origin. */
  url?: string;
  /** Starts the worker that calls `serve` with the same `databases`. */
  worker: () => Port;
  /**
   * A database is kept under its name in `databases`, on the device and in Starling, and polls for
   * other devices' changes. Name what differs here. Starling takes names of up to 64 lowercase
   * letters, digits, `-` and `_`.
   */
  files?: { [K in keyof Databases]?: Partial<SyncedFile> };
  /**
   * Only for an app that works signed out. Copies what was made then into the account that the
   * user signed in to. The signed-out files are deleted once it resolves.
   */
  join?: (
    local: Handles<Databases>,
    account: Handles<Databases>,
  ) => Promise<void>;
};

export type StarlingClient<Databases extends Definitions> = {
  /** Opens a database for `account.session.target`. Pass the whole of this to `createStarlingHooks`. */
  client: Client<Databases, TargetOpeners<Databases>>;
  account: Account;
};

/**
 * An app's side of Starling: its databases, which run in a worker and sync as whoever is signed in,
 * and the account that signs them in. Call it once per page.
 */
export function createStarlingClient<Databases extends Definitions>(
  databases: Databases,
  {
    worker,
    files = {},
    join,
    url = window.location.origin,
    ...options
  }: StarlingClientOptions<Databases>,
): StarlingClient<Databases> {
  const names: (keyof Databases & string)[] = Object.keys(databases);
  const { account, fetch, openOptions } = createAccount<
    ReturnType<typeof openAll>
  >({
    ...options,
    url,
    open: openAll,
    join: join && ((local, joined) => join(local.handles, joined.handles)),
  });

  const open = {} as TargetOpeners<Databases>;
  for (const name of names) {
    open[name] = (target) =>
      openOptions(target, { file: name, database: name, ...files[name] });
  }
  const client = createClient(databases, { worker, fetch, open });

  /** Every database of one user, as the account syncs, closes and deletes them together. */
  function openAll(target: DataTarget) {
    const handles = {} as Handles<Databases>;
    // `open` takes its opener's own arguments, which TypeScript can't see are always a target.
    const openFor = client.open as (
      name: string,
      target: DataTarget,
    ) => Handle<DatabaseDefinition>;
    for (const name of names) {
      handles[name] = openFor(name, target) as Handle<Databases[typeof name]>;
    }
    const all = Object.values<Handle<DatabaseDefinition>>(handles);
    return {
      handles,
      sync: async () => void (await Promise.all(all.map((db) => db.sync()))),
      close: async () => void (await Promise.all(all.map((db) => db.close()))),
      destroy: async () =>
        void (await Promise.all(all.map((db) => db.destroy()))),
    };
  }

  return { client, account };
}
