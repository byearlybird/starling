import type { Db } from "@byearlybird/starling-db";
import type { DatabaseDefinition } from "./database";
import { dbError } from "./error";
import type { Files } from "./files";
import { syncOverHttp, type SyncFetch } from "./http";
import { mergeFile } from "./merge";
import { withPrivateFields } from "./private-fields";
import type {
  OpenOptions,
  Port,
  SyncStatus,
  ToPage,
  ToWorker,
} from "./protocol";

/** A message that the page waits for an answer to. */
type Request = Exclude<ToWorker, { type: "open" | "fetched" | "fetch-failed" }>;

function noting<T extends object>(tx: T, wrote: () => void): T {
  return new Proxy(tx, {
    get(target, name) {
      const value = Reflect.get(target, name, target);
      if (typeof value !== "function") return value;
      if (name === "insert" || name === "update" || name === "delete") {
        return (...args: unknown[]) => {
          const result = value.apply(target, args);
          wrote();
          return result;
        };
      }
      return value.bind(target);
    },
  });
}

/** Whether the device is offline, or the user has to sign in again. The app shows both. */
function isExpected(error: unknown): boolean {
  const { code, status } = (error ?? {}) as {
    code?: unknown;
    status?: unknown;
  };
  return code === "network" || status === 401;
}

/** How long a sync gathers changes before it tells the page, which then reads its queries again. */
const TELL_EVERY_MS = 500;

/**
 * Answers the client on the other end of `port`, with its databases kept in `files`.
 * `open` gets no answer. So a database that fails to open fails its first call instead.
 */
export function host(
  port: Port,
  databases: Record<string, DatabaseDefinition>,
  files: Files,
) {
  const opened = new Map<number, Opened>();
  const post = (message: ToPage) => port.postMessage(message);
  const fetching = new Map<
    number,
    { resolve(response: Response): void; reject(error: Error): void }
  >();
  let nextFetch = 0;
  const fetchOnPage: SyncFetch = (url, init) =>
    new Promise((resolve, reject) => {
      const id = ++nextFetch;
      fetching.set(id, { resolve, reject });
      post({ type: "fetch", id, url, init });
    });

  async function answer(message: Request): Promise<unknown> {
    if (message.type === "list-files") return files.list();
    if (message.type === "remove-files") {
      await Promise.all(message.files.map((file) => files.remove(file)));
      return;
    }
    if (message.type === "merge") {
      const definition = databases[message.database];
      return mergeFile(message, definition, files, fetchOnPage);
    }
    const database = opened.get(message.handle);
    if (!database) throw dbError("closed", "that database was closed");
    const result = await database.handle(message);
    if (message.type === "close") opened.delete(message.handle);
    return result;
  }

  port.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
    if (data.type === "fetched" || data.type === "fetch-failed") {
      const call = fetching.get(data.id);
      fetching.delete(data.id);
      if (data.type === "fetch-failed")
        call?.reject(new TypeError(data.message));
      // A status such as 204 can't have a body, even an empty one.
      else
        call?.resolve(
          new Response(data.body === "" ? null : data.body, {
            status: data.status,
          }),
        );
      return;
    }
    if (data.type === "open") {
      opened.set(
        data.handle,
        new Opened(data, databases[data.database], files, post, fetchOnPage),
      );
      return;
    }
    try {
      post({ type: "result", id: data.id, value: await answer(data) });
    } catch (error) {
      // An error is rebuilt on the page. Its `code` (a database's) and `status` (a sync's) go
      // with it, so the page can tell errors apart the way the worker could.
      const { code, status } = (error ?? {}) as {
        code?: unknown;
        status?: unknown;
      };
      post({
        type: "error",
        id: data.id,
        message: error instanceof Error ? error.message : String(error),
        ...(typeof code === "string" && { code }),
        ...(typeof status === "number" && { status }),
      });
    }
  };
}

class Opened {
  /** The channel to other tabs that have the same file open. Each side hears of the other's writes through it. */
  private readonly tabs: BroadcastChannel;
  private closed = false;
  private pollTimer?: ReturnType<typeof setTimeout>;
  private running?: Promise<void>;
  private again = false;
  /** The last failure logged, so that polling doesn't log it again each time. */
  private logged?: string;

  constructor(
    private readonly options: OpenOptions & {
      handle: number;
      database: string;
    },
    private readonly definition: DatabaseDefinition | undefined,
    private readonly files: Files,
    private readonly post: (message: ToPage) => void,
    private readonly send: SyncFetch,
  ) {
    this.tabs = new BroadcastChannel(
      `@byearlybird/starling-client:${options.file}`,
    );
    this.tabs.onmessage = () => this.changed(false);
    if (options.sync) this.syncInBackground();
  }

  /** Checked on each use, as `open` has no answer to report it with. */
  private requireDefinition(): DatabaseDefinition {
    const { database, sync, fieldKey } = this.options;
    if (!this.definition)
      throw dbError(
        "invalid",
        `no database is named "${database}": add it to serve()`,
      );
    if (this.definition.privateFields && sync && fieldKey === undefined)
      throw dbError(
        "invalid",
        `"${database}" has private fields, so it needs a fieldKey to sync`,
      );
    return this.definition;
  }

  /**
   * Refuses once the database is closed. Otherwise a sync that was waiting for its server would make
   * the file again after it was deleted, such as by signing out.
   */
  private async use<R>(run: (db: Db) => R): Promise<R> {
    if (this.closed) throw dbError("closed", "that database was closed");
    return this.files.use(this.options.file, run);
  }

  async handle(
    message: Extract<Request, { type: "call" | "sync" | "close" }>,
  ): Promise<unknown> {
    if (message.type === "sync") return this.sync();
    if (message.type === "close") return this.close(message.destroy);
    const definition = this.requireDefinition();
    const { group, name } = message;
    const what = group === "queries" ? "query" : "mutator";
    const run = Object.hasOwn(definition[group], name)
      ? definition[group][name]
      : undefined;
    if (!run)
      throw dbError(
        "invalid",
        `"${name}" is not a ${what} of "${this.options.database}"`,
      );
    let wrote = false;
    const result = await this.use((db) =>
      db.transaction((tx) => {
        const noted = noting(tx, () => {
          // Thrown inside the transaction, so the write is rolled back.
          if (group === "queries")
            throw dbError("invalid", `${name} is a query, so it can't write`);
          wrote = true;
        });
        const { privateFields } = definition;
        return run(
          privateFields
            ? withPrivateFields(noted, privateFields, this.options.fieldKey)
            : noted,
          ...message.args,
        );
      }),
    );
    if (wrote) {
      this.changed(true);
      this.syncInBackground();
    }
    return result;
  }

  /** Tells the page of a change. For a write in this tab, also tells the other tabs. */
  private changed(here: boolean) {
    if (this.closed) return;
    this.post({ type: "changed", handle: this.options.handle });
    if (here) this.tabs.postMessage("changed");
  }

  private status(status: SyncStatus) {
    if (!this.closed)
      this.post({ type: "status", handle: this.options.handle, status });
  }

  /** For a sync that no call waits for, so that a failure the app can't explain is logged. */
  private syncInBackground() {
    this.sync().then(
      () => (this.logged = undefined),
      (error: unknown) => {
        if (this.closed || isExpected(error)) return;
        const message = String(error);
        if (message === this.logged) return;
        this.logged = message;
        console.error(`Couldn't sync ${this.options.file}`, error);
      },
    );
  }

  /** If called during a sync, syncs again once that one is done, and resolves after the second. */
  sync(): Promise<void> {
    if (!this.options.sync || this.closed) return Promise.resolve();
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.rounds().finally(() => {
      this.running = undefined;
      this.pollLater();
    });
    return this.running;
  }

  private async rounds() {
    this.status("syncing");
    try {
      do {
        this.again = false;
        await this.syncOnce();
      } while (this.again && !this.closed);
      this.status("synced");
    } catch (error) {
      // Offline, or the server is down. What was written waits here and goes with the next sync.
      this.status("offline");
      throw error;
    }
  }

  /**
   * Syncs once, and tells the page of what arrives while the rest is still on its way. What arrived
   * is saved even if the sync then fails, so the page hears of that too.
   */
  private async syncOnce() {
    const { url } = this.options.sync!;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tell = () => {
      clearTimeout(timer);
      timer = undefined;
      this.changed(true);
    };
    try {
      this.requireDefinition();
      await syncOverHttp({
        use: (run) => this.use(run),
        url,
        send: this.send,
        onChange: () => (timer ??= setTimeout(tell, TELL_EVERY_MS)),
      });
    } finally {
      if (timer !== undefined) tell();
    }
  }

  /** Called when any sync ends, so polling only fills the gaps between syncs. */
  private pollLater() {
    const ms = this.options.sync?.pollMs;
    if (ms === undefined || this.closed) return;
    clearTimeout(this.pollTimer);
    this.pollTimer = setTimeout(() => {
      if (!this.running) this.syncInBackground();
    }, ms);
  }

  private async close(destroy: boolean) {
    this.closed = true;
    clearTimeout(this.pollTimer);
    this.tabs.close();
    if (destroy) await this.files.remove(this.options.file);
  }
}
