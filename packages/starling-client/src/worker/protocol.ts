import type { SyncFetch } from "./http";

/** Whether a database is in step with its server. */
export type SyncStatus = "syncing" | "synced" | "offline";

export type SyncOptions = {
  /** Where each request of a sync is POSTed, as JSON. The server answers with `db.answerSync`'s reply, as JSON. */
  url: string;
  /**
   * Also syncs this many milliseconds after each sync ends, to hear of other devices' writes.
   */
  pollMs?: number;
};

export type OpenOptions = {
  /** The database's file in this origin's OPFS, as `open` from `@byearlybird/starling-db/web` takes it, such as `tasks.starling`. */
  file: string;
  sync?: SyncOptions;
  /**
   * Encrypts the definition's `privateFields`: 32 bytes, in base64. A database that has private
   * fields can't sync without it. Always open a file with the same one.
   */
  fieldKey?: string;
};

export type MergeOptions = {
  /** Names the definition in `databases`, which says what to encrypt. */
  database: string;
  /** A file whose private fields aren't encrypted. */
  from: string;
  to: Required<OpenOptions>;
};

/**
 * Messages from the page to the worker. A call (each message but `open`, `fetched` and
 * `fetch-failed`) has an `id`, which its `result` or `error` echoes.
 */
export type ToWorker =
  | ({
      type: "open";
      handle: number;
      database: string;
    } & OpenOptions)
  | {
      type: "call";
      id: number;
      handle: number;
      group: "queries" | "mutators";
      name: string;
      args: unknown[];
    }
  | { type: "list-files"; id: number }
  | { type: "remove-files"; id: number; files: string[] }
  | ({ type: "merge"; id: number } & MergeOptions)
  | { type: "sync"; id: number; handle: number }
  | { type: "close"; id: number; handle: number }
  | { type: "fetched"; id: number; status: number; body: string }
  | { type: "fetch-failed"; id: number; message: string };

export type ToPage =
  | { type: "result"; id: number; value: unknown }
  /** `code` is a database error's code, and `status` is the HTTP status of a sync that failed. */
  | {
      type: "error";
      id: number;
      message: string;
      code?: string;
      status?: number;
    }
  | { type: "changed"; handle: number }
  | { type: "status"; handle: number; status: SyncStatus }
  | { type: "fetch"; id: number; url: string; init: Parameters<SyncFetch>[1] };

/** One end of a channel: a `Worker` on the page, the worker's `self` inside it, or the `MessagePort` that `memoryWorker` returns. */
export type Port = {
  postMessage(message: unknown): void;
  onmessage: ((event: MessageEvent) => unknown) | null;
  onerror?: ((event: ErrorEvent) => unknown) | null;
};
