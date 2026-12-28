import { open, sync } from "@byearlybird/starling-db";
import type { FileAdapter, SharedDb } from "@byearlybird/starling-db";
import type { DatabaseDefinition } from "./database";
import { dbError } from "./error";
import { httpExchange, type SyncFetch } from "./http";
import { withPrivateFields } from "./private-fields";
import type {
  OpenOptions,
  Port,
  SyncStatus,
  ToPage,
  ToWorker,
} from "./protocol";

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

/** How long a sync gathers changes before it tells the page, which then reads its queries again. */
const TELL_EVERY_MS = 500;

/**
 * Answers the client on the other end of `port`, with its databases kept by `adapter`.
 * `open` gets no answer. So a database that fails to open fails its first call instead.
 */
export function host(
  port: Port,
  databases: Record<string, DatabaseDefinition>,
  adapter: FileAdapter,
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
      const send = data.fetchOnPage ? fetchOnPage : undefined;
      opened.set(
        data.handle,
        new Opened(data, databases[data.database], adapter, post, send),
      );
      return;
    }
    try {
      const database = opened.get(data.handle);
      if (!database) throw dbError("closed", "that database was closed");
      post({ type: "result", id: data.id, value: await database.handle(data) });
      if (data.type === "close") opened.delete(data.handle);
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
  private readonly db: Promise<SharedDb>;
  /** The channel to other tabs that have the same file open. Each side hears of the other's writes through it. */
  private readonly tabs: BroadcastChannel;
  private closed = false;
  private pollTimer?: ReturnType<typeof setTimeout>;
  private running?: Promise<void>;
  private again = false;

  constructor(
    private readonly options: OpenOptions & {
      handle: number;
      database: string;
      device?: string;
    },
    /** The definition whose queries and mutators the page calls. `undefined` if none has the name. */
    private readonly kind: DatabaseDefinition | undefined,
    private readonly adapter: FileAdapter,
    private readonly post: (message: ToPage) => void,
    private readonly send: SyncFetch | undefined,
  ) {
    const { file, device } = options;
    this.db = (async () => {
      if (!kind)
        throw dbError(
          "invalid",
          `no database is named "${options.database}": add it to serve()`,
        );
      if (kind.privateFields && options.sync && options.fieldKey === undefined)
        throw dbError(
          "invalid",
          `"${options.database}" has private fields, so it needs a fieldKey to sync`,
        );
      return open(file, { device, adapter });
    })();
    this.db.catch(() => {}); // Not lost: the first call on it reports why it didn't open.
    this.tabs = new BroadcastChannel(`@byearlybird/starling-client:${file}`);
    this.tabs.onmessage = () => this.changed(false);
    if (options.sync) this.sync().catch(() => {});
  }

  async handle(
    message: Exclude<ToWorker, { type: "open" | "fetched" | "fetch-failed" }>,
  ): Promise<unknown> {
    if (message.type === "sync") return this.sync();
    if (message.type === "close") return this.close(message.destroy);
    const shared = await this.db;
    const { group, name } = message;
    const what = group === "queries" ? "query" : "mutator";
    const run = Object.hasOwn(this.kind![group], name)
      ? this.kind![group][name]
      : undefined;
    if (!run)
      throw dbError(
        "invalid",
        `"${name}" is not a ${what} of "${this.options.database}"`,
      );
    let wrote = false;
    const result = await shared.use((db) =>
      db.transaction((tx) => {
        const noted = noting(tx, () => {
          // Thrown inside the transaction, so the write is rolled back.
          if (group === "queries")
            throw dbError("invalid", `${name} is a query, so it can't write`);
          wrote = true;
        });
        const { privateFields } = this.kind!;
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
      this.sync().catch(() => {});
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

  /**
   * Syncs with the server. If called during a sync, it syncs again once that sync is done, and
   * resolves after the second one.
   */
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
    const { url, headers } = this.options.sync!;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tell = () => {
      clearTimeout(timer);
      timer = undefined;
      this.changed(true);
    };
    try {
      await sync(await this.db, httpExchange(url, headers, this.send), {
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
      if (!this.running) this.sync().catch(() => {});
    }, ms);
  }

  private async close(destroy: boolean) {
    this.closed = true;
    clearTimeout(this.pollTimer);
    this.tabs.close();
    await (await this.db.catch(() => undefined))?.close();
    if (destroy) await this.adapter.remove(this.options.file);
  }
}
