import type { DatabaseDefinition } from "./database";
import { dbError } from "./error";
import type { SyncFetch } from "./http";
import type {
  OpenOptions,
  Port,
  SyncStatus,
  ToPage,
  ToWorker,
} from "./protocol";

type Remote<F> = F extends (tx: any, ...args: infer Args) => infer R
  ? (...args: Args) => Promise<R>
  : never;

type RemoteAll<Functions> = {
  readonly [K in keyof Functions]: Remote<Functions[K]>;
};

/** The controls of a database the page opened. A handle has these plus its queries and mutators. */
export type Controls = {
  /** Whether the database is in step with its server. `undefined` if it doesn't sync. */
  readonly status: SyncStatus | undefined;
  /** Whether the handle was closed or its file destroyed. Open the database again for one that works. */
  readonly closed: boolean;
  /**
   * Calls `listener` after every change, whether from a mutator that wrote in any tab or from a sync.
   * Returns a function that stops the listener.
   */
  onChange(listener: () => void): () => void;
  onStatus(listener: (status: SyncStatus) => void): () => void;
  /**
   * Syncs now, and resolves once in step. Rejects if the server can't be reached. If the server
   * answered with a status that is not a success, the error has that `status`.
   */
  sync(): Promise<void>;
  /**
   * Closes the database in this tab, once every `open` of it has closed. This matters because
   * opening the same file again gives the same handle.
   * Calls on the handle reject after it closes.
   */
  close(): Promise<void>;
  /**
   * Closes the database for everyone in this tab who opened it, and deletes its file from this
   * browser. To delete a database that isn't open, open it and destroy it.
   */
  destroy(): Promise<void>;
};

/**
 * The page's handle to a database of the definition `D`, such as `Handle<typeof Tasks>`.
 * A call rejects with the error that its query or mutator threw in the worker. An error from the
 * database keeps its `code`, such as "exists" or "not-found".
 */
export type Handle<D extends DatabaseDefinition> = {
  /** The database's queries. Each reads, and tells no one. */
  readonly query: RemoteAll<D["queries"]>;
  /** The database's mutators. Each is one transaction. */
  readonly mutate: RemoteAll<D["mutators"]>;
} & Controls;

/**
 * How each database is opened. Each opener turns what the app passes to `open` into the database's
 * options. An opener takes one argument at most, so pass several values in an object.
 */
export type Openers<Databases> = {
  [K in keyof Databases]: (arg?: any) => OpenOptions;
};

/** What `createClient` returns: the page's access to its databases. Each database is named by its opener's argument. */
export type Client<
  Databases extends Record<string, DatabaseDefinition>,
  Open extends Openers<Databases> = Openers<Databases>,
> = {
  readonly databases: Databases;
  /**
   * Opens a database of the definition that `database` names in `databases`, as its opener says.
   * The handle can be used at once, because calls wait until the database is open.
   * Opening a file that's already open gives the same handle, and counts as another open. The
   * handle closes when each `open` has closed.
   */
  open<K extends keyof Databases & string>(
    database: K,
    ...arg: Parameters<Open[K]>
  ): Handle<Databases[K]>;
  /**
   * The name of the file a database is kept in, as its opener says.
   * Two openers that give the same name open one database.
   */
  file<K extends keyof Databases & string>(
    database: K,
    ...arg: Parameters<Open[K]>
  ): string;
  /** The worst status of the open databases that sync. Show it as the app's status. */
  readonly status: SyncStatus;
  onStatus(listener: (status: SyncStatus) => void): () => void;
  /** Closes every database and stops the worker. */
  close(): Promise<void>;
};

type ClientOptions<Open> = {
  worker: () => Port;
  device?: string;
  open: Open;
  fetch?: SyncFetch;
};

/**
 * Creates the page's access to its databases, which run in a worker. The worker must `serve` the
 * same `databases`.
 * `open` says once, for each database, how it's opened: its file, and how it syncs.
 * Nothing starts until a database is opened.
 * `device` names this browser's copy of the data in its writes. When left out, it is a random name
 * that changes from time to time. No other copy may use the same name, and it must not be empty or
 * hold whitespace.
 * `fetch`, if given, sends every sync's requests from the page instead of from the worker. Pass one
 * that only works on the page, such as the `fetch` of Tauri's HTTP plugin, which keeps its own
 * cookies.
 */
export function createClient<
  Databases extends Record<string, DatabaseDefinition>,
  Open extends Openers<Databases>,
>(databases: Databases, options: ClientOptions<Open>): Client<Databases, Open> {
  const { device } = options;
  if (device === "") throw dbError("invalid", "`device` must not be empty");
  let worker: Port | undefined;
  /** Why the worker didn't load, if it didn't. Every call then rejects with it. */
  let loadError: Error | undefined;
  let nextId = 0;
  const waiting = new Map<
    number,
    { resolve: (value: any) => void; reject: (error: Error) => void }
  >();
  const handles = new Map<number, HandleState>();
  const statusListeners = new Set<(status: SyncStatus) => void>();
  /** Each open handle, keyed `${database}\n${file}`, with how many opens it has. */
  const shared = new Map<string, { db: Handle<any>; opens: number }>();
  let overall: SyncStatus = "synced";

  function post(message: ToWorker) {
    if (!worker) {
      const started = options.worker();
      started.onmessage = ({ data }: MessageEvent<ToPage>) => {
        // It loaded, so an error from now on is one that it survives.
        started.onerror = null;
        receive(data);
      };
      started.onerror = ({ message }) => failToLoad(message);
      worker = started;
    }
    worker.postMessage(message);
  }

  /** `reason` is missing when the script couldn't be fetched. */
  function failToLoad(reason: string | undefined) {
    loadError = dbError(
      "worker",
      `the worker failed to load${reason ? `: ${reason}` : ""}`,
    );
    for (const { reject } of waiting.values()) reject(loadError);
    waiting.clear();
    for (const handle of handles.values()) {
      if (handle.status !== undefined) setStatus(handle, "offline");
    }
  }

  function request(
    message: WithoutId<Extract<ToWorker, { id: number }>>,
  ): Promise<any> {
    if (loadError) return Promise.reject(loadError);
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      post({ ...message, id } as ToWorker);
    });
  }

  async function fetchFor(
    send: SyncFetch,
    message: Extract<ToPage, { type: "fetch" }>,
  ) {
    const { id, url, init } = message;
    try {
      const response = await send(url, init);
      post({
        type: "fetched",
        id,
        status: response.status,
        body: await response.text(),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      post({ type: "fetch-failed", id, message: reason });
    }
  }

  function receive(message: ToPage) {
    if (message.type === "fetch") {
      if (options.fetch) void fetchFor(options.fetch, message);
      return;
    }
    if (message.type === "result" || message.type === "error") {
      const call = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.type === "result") call?.resolve(message.value);
      else {
        const { code, status } = message;
        call?.reject(
          Object.assign(new Error(message.message), {
            ...(code !== undefined && { code }),
            ...(status !== undefined && { status }),
          }),
        );
      }
      return;
    }
    const handle = handles.get(message.handle);
    if (!handle) return;
    if (message.type === "changed") {
      for (const listener of handle.changeListeners) listener();
    } else {
      setStatus(handle, message.status);
    }
  }

  function setStatus(handle: HandleState, status: SyncStatus) {
    handle.status = status;
    for (const listener of handle.statusListeners) listener(status);
    updateOverall();
  }

  function optionsFor(database: string, arg: unknown[]): OpenOptions {
    if (!databases[database])
      throw dbError("invalid", `no database is named "${database}"`);
    const opener = options.open[database];
    if (!opener)
      throw dbError(
        "invalid",
        `createClient's \`open\` doesn't say how "${database}" is opened`,
      );
    return opener(...arg);
  }

  function updateOverall() {
    const all = [...handles.values()].map((handle) => handle.status);
    const next: SyncStatus = all.includes("offline")
      ? "offline"
      : all.includes("syncing")
        ? "syncing"
        : "synced";
    if (next === overall) return;
    overall = next;
    for (const listener of statusListeners) listener(next);
  }

  return {
    databases,
    get status() {
      return overall;
    },
    onStatus(listener) {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },

    async close() {
      await Promise.all([...handles.values()].map((handle) => handle.shut()));
      worker?.terminate?.();
      worker = undefined;
      loadError = undefined;
    },

    file: (database, ...arg) => optionsFor(database, arg).file,

    open(database, ...arg) {
      const openOptions = optionsFor(database, arg);
      const kind = databases[database]!; // `optionsFor` throws if there is none.
      const pollMs = openOptions.sync?.pollMs;
      if (pollMs !== undefined && !(pollMs > 0)) {
        throw dbError(
          "invalid",
          `sync.pollMs must be more than 0, not ${pollMs}`,
        );
      }
      const sharedAs = `${database}\n${openOptions.file}`;
      const open = shared.get(sharedAs);
      if (open) {
        open.opens++;
        return open.db;
      }
      const handle = ++nextId;
      const startingStatus = loadError ? "offline" : "syncing";
      const state: HandleState = {
        status: openOptions.sync ? startingStatus : undefined,
        changeListeners: new Set(),
        statusListeners: new Set(),
        shut: () => shut(false),
      };
      handles.set(handle, state);
      updateOverall();
      // Posted before any message about this handle, so that each reaches the worker after its
      // database is opened. A database destroyed before the end of this task, such as one opened
      // only to be destroyed, is opened without syncing, so that it never reaches the server.
      let posted = false;
      const postOpen = (sync = true) => {
        if (posted) return;
        posted = true;
        const { sync: syncOptions, ...rest } = openOptions;
        post({
          type: "open",
          handle,
          database,
          device,
          fetchOnPage: !!options.fetch,
          ...rest,
          ...(sync && { sync: syncOptions }),
        });
      };
      queueMicrotask(() => postOpen());
      let shutting: Promise<void> | undefined;
      const shut = (destroy: boolean) => {
        postOpen(!destroy);
        if (shared.get(sharedAs)?.db === db) shared.delete(sharedAs);
        shutting ??= (async () => {
          await request({ type: "close", handle, destroy }).catch((error) => {
            // A worker that didn't load has nothing to close, but it can't delete a file either.
            if (destroy || error !== loadError) throw error;
          });
          handles.delete(handle);
          updateOverall();
        })();
        return shutting;
      };

      const controls: Controls = {
        get status() {
          return state.status;
        },
        get closed() {
          return shutting !== undefined;
        },
        onChange(listener) {
          state.changeListeners.add(listener);
          return () => state.changeListeners.delete(listener);
        },
        onStatus(listener) {
          state.statusListeners.add(listener);
          return () => state.statusListeners.delete(listener);
        },
        sync: () => {
          postOpen();
          return request({ type: "sync", handle });
        },
        close: async () => {
          const open = shared.get(sharedAs);
          if (open?.db === db && --open.opens > 0) return;
          await shut(false);
        },
        destroy: () => shut(true),
      };
      const remote = (group: "queries" | "mutators") =>
        Object.fromEntries(
          Object.keys(kind[group]).map((name) => [
            name,
            (...args: unknown[]) => {
              postOpen();
              return request({ type: "call", handle, group, name, args });
            },
          ]),
        );
      // Copies the property descriptors, so `status` and `closed` stay getters.
      const db: Handle<any> = Object.defineProperties(
        { query: remote("queries"), mutate: remote("mutators") },
        Object.getOwnPropertyDescriptors(controls),
      ) as Handle<any>;
      shared.set(sharedAs, { db, opens: 1 });
      return db;
    },
  };
}

/** `Omit<T, "id">`, applied to each kind of message separately. */
type WithoutId<T> = T extends unknown ? Omit<T, "id"> : never;

type HandleState = {
  status: SyncStatus | undefined;
  changeListeners: Set<() => void>;
  statusListeners: Set<(status: SyncStatus) => void>;
  /** Closes the handle, however many opens it has. */
  shut: () => Promise<void>;
};
