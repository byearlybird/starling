import type { DatabaseDefinition } from "./database";
import { dbError } from "./error";
import type { SyncFetch } from "./http";
import type {
  MergeOptions,
  OpenOptions,
  Port,
  SyncStatus,
  ToPage,
  ToWorker,
} from "./protocol";

type Remote<F> = F extends (tx: never, ...args: infer Args) => infer R
  ? (...args: Args) => Promise<R>
  : never;

type RemoteAll<Functions> = {
  readonly [K in keyof Functions]: Remote<Functions[K]>;
};

/** The controls of a database the page opened. A handle has these plus its queries and mutators. */
export type Controls = {
  /** Whether the database is in step with its server. `undefined` if it doesn't sync. */
  readonly status: SyncStatus | undefined;
  /** Whether the handle was closed, or its file removed. Open the database again for one that works. */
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
 * The page's end of the worker, which `createStarlingClient` wraps. It knows files, and nothing of
 * who is signed in.
 */
export type WorkerClient<Databases extends Record<string, DatabaseDefinition>> =
  {
    /**
     * The handle can be used at once, because calls wait until the database is open.
     * Opening a file that's already open gives the same handle, and counts as another open. The
     * handle closes when each `open` has closed.
     */
    open<K extends keyof Databases & string>(
      database: K,
      options: OpenOptions,
    ): Handle<Databases[K]>;
    /** The worst status of the open databases that sync. */
    readonly status: SyncStatus;
    onStatus(listener: (status: SyncStatus) => void): () => void;
    /** Closes every database, however many opens each has. */
    closeAll(): Promise<void>;
    listFiles(): Promise<string[]>;
    /** Closes the files that are open, for everyone in this tab, and deletes them all. */
    removeFiles(files: string[]): Promise<void>;
    mergeFile(options: MergeOptions): Promise<void>;
  };

type ClientOptions = {
  worker: () => Port;
  /** Runs on the page, as only it knows who is signed in. */
  fetch: SyncFetch;
};

/** The worker must `serve` the same `databases`. It starts with the first call. */
export function createWorkerClient<
  Databases extends Record<string, DatabaseDefinition>,
>(databases: Databases, options: ClientOptions): WorkerClient<Databases> {
  let worker: Port | undefined;
  /** Why the worker didn't load, if it didn't. Every call then rejects with it. */
  let loadError: Error | undefined;
  let nextId = 0;
  let hasAskedToPersist = false;
  const waiting = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  const handles = new Map<number, HandleState>();
  const statusListeners = new Set<(status: SyncStatus) => void>();
  /** By file. */
  const shared = new Map<
    string,
    { db: Handle<DatabaseDefinition>; opens: number; shut: () => Promise<void> }
  >();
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

  /**
   * Asks the browser not to delete this site's files when space runs low, as they may hold writes that
   * are nowhere else. Asked at the first write, as Firefox then asks the user. Workers can't ask.
   */
  function askToPersist() {
    if (hasAskedToPersist) return;
    hasAskedToPersist = true;
    // Missing outside a browser, and on a page that isn't served over HTTPS.
    const storage = navigator.storage as Partial<StorageManager> | undefined;
    storage?.persist?.().catch((error: unknown) => {
      console.warn("Couldn't ask to keep this site's data", error);
    });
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
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each message has its own kind of answer
  ): Promise<any> {
    if (loadError) return Promise.reject(loadError);
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      post({ ...message, id });
    });
  }

  async function fetchFor({
    id,
    url,
    init,
  }: Extract<ToPage, { type: "fetch" }>) {
    try {
      const response = await options.fetch(url, init);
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
      void fetchFor(message);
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

  function updateOverall() {
    const next = worstOf([...handles.values()].map(({ status }) => status));
    if (next === overall) return;
    overall = next;
    for (const listener of statusListeners) listener(next);
  }

  return {
    get status() {
      return overall;
    },
    onStatus(listener) {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },

    async closeAll() {
      await Promise.all([...handles.values()].map((handle) => handle.shut()));
    },

    listFiles: () => request({ type: "list-files" }),
    async removeFiles(files) {
      // All posted at once, so that a file opened again after this call is a new one.
      await Promise.all([
        ...files.map((file) => shared.get(file)?.shut()),
        request({ type: "remove-files", files }),
      ]);
    },
    mergeFile: (options) => request({ type: "merge", ...options }),

    open(database, openOptions) {
      const kind = databases[database];
      if (!kind) throw dbError("invalid", `no database is named "${database}"`);
      const { file } = openOptions;
      const open = shared.get(file);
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
        shut,
      };
      handles.set(handle, state);
      updateOverall();
      post({ type: "open", handle, database, ...openOptions });
      let shutting: Promise<void> | undefined;
      function shut() {
        if (shared.get(file)?.db === db) shared.delete(file);
        shutting ??= (async () => {
          await request({ type: "close", handle }).catch((error) => {
            // A worker that didn't load has nothing to close.
            if (error !== loadError) throw error;
          });
          handles.delete(handle);
          updateOverall();
        })();
        return shutting;
      }

      const remote = (group: "queries" | "mutators") =>
        Object.fromEntries(
          Object.keys(kind[group]).map((name) => [
            name,
            (...args: unknown[]) => {
              if (group === "mutators") askToPersist();
              return request({ type: "call", handle, group, name, args });
            },
          ]),
        );

      const db: Handle<DatabaseDefinition> = {
        query: remote("queries"),
        mutate: remote("mutators"),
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
        sync: () => request({ type: "sync", handle }),
        close: async () => {
          const open = shared.get(file);
          if (open?.db === db && --open.opens > 0) return;
          await shut();
        },
      };
      shared.set(file, { db, opens: 1, shut });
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

function worstOf(statuses: readonly (SyncStatus | undefined)[]): SyncStatus {
  if (statuses.includes("offline")) return "offline";
  if (statuses.includes("syncing")) return "syncing";
  return "synced";
}
