import {
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { Session } from "../account";
import type { DataTarget } from "../data-target";
import type { StarlingClient } from "../starling-client";
import type {
  Client,
  DatabaseDefinition,
  Handle,
  OpenOptions,
  Openers,
  SyncStatus,
} from "../worker";
import { dbError } from "../worker/error";

/**
 * How a hook names a database, as `client.open` does. A database whose opener takes no argument is
 * its name, such as `"home"`. One whose opener takes an argument is the pair: `["project", id]`.
 */
export type DatabaseRef<Open> = {
  [Name in keyof Open & string]:
    | ([] extends OpenerArg<Open[Name]> ? Name : never)
    | (OpenerArg<Open[Name]> extends []
        ? never
        : readonly [Name, OpenerArg<Open[Name]>[0]]);
}[keyof Open & string];

type OpenerArg<Opener> = Opener extends (...arg: infer Arg) => unknown
  ? Arg
  : never;

type NameOf<Ref> = Ref extends readonly [infer Name, ...unknown[]] ? Name : Ref;

/** What `useDatabase` gives: the part of a handle a component uses. The hook closes it. */
export type Opened<Definition extends DatabaseDefinition> = Pick<
  Handle<Definition>,
  "query" | "mutate" | "sync"
>;

/**
 * A query as a component sees it. `data` is set only once it has loaded, and `error` only if the
 * latest load failed.
 */
export type QueryResult<T> =
  | { status: "pending"; data: undefined; error: undefined }
  | { status: "error"; data: undefined; error: unknown }
  | { status: "success"; data: T; error: undefined };

const PENDING = {
  status: "pending",
  data: undefined,
  error: undefined,
} as const;

/** One query on one database: its latest result, kept for every component that asks for it. */
type Entry = {
  db: Handle<DatabaseDefinition>;
  state: QueryResult<unknown>;
  /** Resolves once the first load has succeeded or failed. */
  settled: Promise<void>;
  listeners: Set<() => void>;
  /** Set while the entry waits to be dropped, because nothing uses it. */
  timer?: ReturnType<typeof setTimeout>;
  /** Forgets the entry and closes its database. */
  drop: () => void;
};

type Target = [name: string, ...arg: unknown[]];
/** One query to load: where, which, and with what. The key tells it from every other. */
type Request = { key: string; target: Target; query: string; args: unknown[] };

type AnyClient = Client<Record<string, DatabaseDefinition>>;

/** Delays a close for a moment, so that React's double mount in development doesn't close what it opens again. */
const later = (close: () => unknown) => setTimeout(close, 0);

/**
 * Makes the hooks for `client`. Call it once, next to where the client is made.
 * The README beside this file says how each hook names a database.
 * `keepMs` is how long a query's result, and its database, are kept after the last component stops
 * using them. A component that mounts within that time shows the result at once.
 */
export function createHooks<
  Databases extends Record<string, DatabaseDefinition>,
  Open extends Openers<Databases>,
>(
  typedClient: Client<Databases, Open>,
  { keepMs = 1000 }: { keepMs?: number } = {},
) {
  // The hooks' own types check each call. Inside, a database is a name and an opener's argument.
  const client = typedClient as unknown as AnyClient;
  const entries = new Map<string, Entry>();

  type Ref = DatabaseRef<Open>;
  type Definition<R> = Databases[NameOf<R> & keyof Databases];
  type Queries<R> = Handle<Definition<R>>["query"];
  type Data<R, Q extends keyof Queries<R>> = Awaited<ReturnType<Queries<R>[Q]>>;

  /** A reference, as what `client.open` takes: the name, then the opener's argument if there is one. */
  function target(database: unknown): Target {
    return typeof database === "string"
      ? [database]
      : (database as [string, unknown]);
  }

  /** The key holds all that tells one entry from another: the database's file, the query and its arguments. */
  function request(target: Target, query: string, args: unknown[]): Request {
    const [name, ...arg] = target;
    return {
      target,
      query,
      args,
      key: keyOf([name, client.file(name, ...arg), query, args], query),
    };
  }

  /**
   * The entry for a request. The first time, it opens the database, loads the query, and loads it
   * again after each change. The database stays open until the entry is dropped.
   */
  function entryFor({ key, target, query, args }: Request): Entry {
    const existing = entries.get(key);
    if (existing && !isStale(existing)) return existing;
    existing?.drop();
    const [name, ...arg] = target;
    const db = client.open(name, ...arg);
    const { promise: settled, resolve: settle } = Promise.withResolvers<void>();
    const entry: Entry = {
      db,
      state: PENDING,
      settled,
      listeners: new Set(),
      drop,
    };
    let latest = 0;
    let dropped = false;
    const set = (state: QueryResult<unknown>) => {
      entry.state = state;
      settle();
      for (const listener of entry.listeners) listener();
      dropWhenUnused(entry);
    };
    const load = () => {
      const attempt = ++latest;
      // A load that settles after a newer one started is ignored.
      const current = () => !dropped && attempt === latest;
      db.query[query]!(...args).then(
        (loaded) => {
          if (!current()) return;
          if (entry.state.status !== "success")
            return set({ status: "success", data: loaded, error: undefined });
          const data = sharing(entry.state.data, loaded);
          if (data !== entry.state.data)
            set({ status: "success", data, error: undefined });
        },
        (error) =>
          current() && set({ status: "error", data: undefined, error }),
      );
    };
    const stop = db.onChange(load);
    function drop() {
      dropped = true;
      clearTimeout(entry.timer);
      stop();
      entries.delete(key);
      void db.close();
    }
    entries.set(key, entry);
    load();
    return entry;
  }

  /** Whether an entry is only kept, and its file was destroyed since, as signing out does. */
  function isStale(entry: Entry): boolean {
    return entry.db.closed && !isUsed(entry);
  }

  /** An entry still loading counts as used, for a component that is waiting on it. */
  function isUsed(entry: Entry): boolean {
    return entry.listeners.size > 0 || entry.state.status === "pending";
  }

  /** Drops an entry `keepMs` after nothing uses it. */
  function dropWhenUnused(entry: Entry) {
    if (isUsed(entry) || entry.timer) return;
    entry.timer = setTimeout(entry.drop, keepMs);
  }

  /** Each request's result, now and after each change. Uses the entries while the component is mounted. */
  function useResults(requests: Request[]): QueryResult<unknown>[] {
    const subscribe = useCallback(
      (listener: () => void) => {
        const used = requests.map((request) => {
          const entry = entryFor(request);
          clearTimeout(entry.timer);
          entry.timer = undefined;
          entry.listeners.add(listener);
          return entry;
        });
        return () => {
          for (const entry of used) {
            entry.listeners.delete(listener);
            dropWhenUnused(entry);
          }
        };
      },
      // A request with the same key is the same request.
      [requests.map(({ key }) => key).join("\n")],
    );
    // `useSyncExternalStore` needs the same array back until a result changes.
    const last = useRef<QueryResult<unknown>[]>([]);
    return useSyncExternalStore(subscribe, () => {
      const next = requests.map(({ key }) => {
        const entry = entries.get(key);
        return entry && !isStale(entry) ? entry.state : PENDING;
      });
      const same =
        next.length === last.current.length &&
        next.every((state, i) => state === last.current[i]);
      if (!same) last.current = next;
      return last.current;
    });
  }

  /** Results that have all loaded. The component waits until then, and a failed load is thrown from it. */
  function useLoaded(requests: Request[]): QueryResult<unknown>[] {
    // Made while rendering, not in an effect. A component that suspends runs no effects, so nothing
    // else would start the loads. All of them start before any wait.
    const made = requests.map(entryFor);
    const results = useResults(requests);
    // Waits for one at a time. Each wait is on that entry's own promise, which stays the same
    // between renders, as `use` needs.
    results.forEach((result, i) => {
      if (result.status === "pending") use(made[i]!.settled);
      if (result.status === "error") throw result.error;
    });
    return results;
  }

  /**
   * A query's result, loaded again after each change to the database.
   * `status` is `"pending"` until it loads, and while `database` is `null`. Then `data` holds what
   * the query returned, or `error` holds why the load failed.
   * It never gives the result of another database, query or arguments.
   * Components that ask for the same query share one load.
   */
  function useQuery<const R extends Ref, Q extends keyof Queries<R> & string>(
    database: R | null,
    query: Q,
    ...args: Parameters<Queries<R>[Q]>
  ): QueryResult<Data<R, Q>> {
    const requests =
      database === null ? [] : [request(target(database), query, args)];
    const [result = PENDING] = useResults(requests) as QueryResult<
      Data<R, Q>
    >[];
    return result;
  }

  /**
   * `useQuery` for a component inside a `<Suspense>` boundary. The component waits until the query
   * has loaded, so `data` is always set.
   * A load that fails is thrown from the component, for the nearest error boundary.
   */
  function useSuspenseQuery<
    const R extends Ref,
    Q extends keyof Queries<R> & string,
  >(
    database: R,
    query: Q,
    ...args: Parameters<Queries<R>[Q]>
  ): { data: Data<R, Q> } {
    const [result] = useLoaded([request(target(database), query, args)]);
    return result as { data: Data<R, Q> };
  }

  /**
   * `useQuery` for a list: one query on each of several databases, such as each project's name.
   * `openWith` holds what the opener takes, once for each database.
   * Returns the results in the order of `openWith`. The list is the same one between renders until
   * a result changes.
   * A database that stays in the list stays open. One that leaves the list is closed.
   */
  function useQueries<
    Name extends keyof Databases & keyof Open & string,
    Q extends keyof Queries<Name> & string,
  >(
    database: Name,
    openWith: readonly OpenerArg<Open[Name]>[0][],
    query: Q,
    ...args: Parameters<Queries<Name>[Q]>
  ): QueryResult<Data<Name, Q>>[] {
    const requests = openWith.map((arg) =>
      request([database, arg], query, args),
    );
    return useResults(requests) as QueryResult<Data<Name, Q>>[];
  }

  /**
   * `useQueries` for a component inside a `<Suspense>` boundary. The component waits until every
   * query has loaded, so each `data` is set.
   * A load that fails is thrown from the component, for the nearest error boundary.
   */
  function useSuspenseQueries<
    Name extends keyof Databases & keyof Open & string,
    Q extends keyof Queries<Name> & string,
  >(
    database: Name,
    openWith: readonly OpenerArg<Open[Name]>[0][],
    query: Q,
    ...args: Parameters<Queries<Name>[Q]>
  ): { data: Data<Name, Q> }[] {
    const requests = openWith.map((arg) =>
      request([database, arg], query, args),
    );
    return useLoaded(requests) as { data: Data<Name, Q> }[];
  }

  /**
   * Opens a database while the component is mounted, for what isn't loaded again: its mutators,
   * `sync`, and a query called once.
   * Returns it at once. Its calls wait until the database is open.
   * Components that open the same file share one handle.
   */
  function useDatabase<const R extends Ref>(
    database: R,
  ): Opened<Definition<R>> {
    const [name, ...arg] = target(database);
    const file = client.file(name, ...arg);
    const waiting = useMemo(
      () => waitingDatabase(client.databases[name]!),
      [name, file],
    );
    useEffect(() => {
      const db = client.open(name, ...arg);
      waiting.open(db);
      return () => void later(() => db.close());
    }, [waiting]);
    return waiting.db as Opened<Definition<R>>;
  }

  /**
   * The sync status to show.
   * With no argument, it is the worst status of all databases together.
   * Given a database, it is that database's own status, and the database is open while the
   * component is mounted. That status is `undefined` until the database is open, or if it doesn't
   * sync.
   */
  function useSyncStatus(): SyncStatus;
  function useSyncStatus<const R extends Ref>(
    database: R,
  ): SyncStatus | undefined;
  function useSyncStatus(database?: Ref): SyncStatus | undefined {
    const overall = useSyncExternalStore(
      client.onStatus,
      // Given a database, the overall status isn't shown, so its changes don't render.
      () => (database === undefined ? client.status : undefined),
    );
    const [name, ...arg] = database === undefined ? [] : target(database);
    const file = name === undefined ? undefined : client.file(name, ...arg);
    const [own, setOwn] = useState<{
      file: string;
      status: SyncStatus | undefined;
    }>();
    useEffect(() => {
      if (name === undefined || file === undefined) return;
      const db = client.open(name, ...arg);
      setOwn({ file, status: db.status });
      const stop = db.onStatus((status) => setOwn({ file, status }));
      return () => {
        stop();
        later(() => db.close());
      };
    }, [name, file]);
    if (file === undefined) return overall;
    return own?.file === file ? own.status : undefined;
  }

  return {
    useDatabase,
    useQueries,
    useQuery,
    useSuspenseQueries,
    useSuspenseQuery,
    useSyncStatus,
  };
}

/**
 * The hooks for what `createStarlingClient` made. Each names a database by its name alone, and
 * shows the files of whoever is signed in: when the user signs in or out, a component's queries
 * load again from the new user's files.
 * `useSession` is the account's session, for a component to render again when it changes.
 */
export function createStarlingHooks<
  Databases extends Record<string, DatabaseDefinition>,
>({ client, account }: StarlingClient<Databases>) {
  type Name = keyof Databases & string;
  type Queries<K extends Name> = Handle<Databases[K]>["query"];
  type Data<K extends Name, Q extends keyof Queries<K>> = Awaited<
    ReturnType<Queries<K>[Q]>
  >;

  // The hooks' own types check each call. Inside, a database is its name and the session's target.
  const hooks = createHooks(
    client as unknown as Client<
      Record<string, DatabaseDefinition>,
      Record<string, (target: DataTarget) => OpenOptions>
    >,
  );

  function useSession(): Session {
    return useSyncExternalStore(account.subscribe, () => account.session);
  }

  /** Changes only when the user does, so a session that ends doesn't render the data again. */
  function useTarget(): DataTarget {
    return useSyncExternalStore(
      account.subscribe,
      () => account.session.target,
    );
  }

  /** `status` is `"pending"` until the query loads. Then `data` holds its result, or `error` why it failed. */
  function useQuery<K extends Name, Q extends keyof Queries<K> & string>(
    database: K,
    query: Q,
    ...args: Parameters<Queries<K>[Q]>
  ): QueryResult<Data<K, Q>> {
    const target = useTarget();
    return hooks.useQuery([database, target], query, ...args) as QueryResult<
      Data<K, Q>
    >;
  }

  /** `useQuery` for a component inside a `<Suspense>` boundary, so `data` is always set. */
  function useSuspenseQuery<K extends Name, Q extends keyof Queries<K> & string>(
    database: K,
    query: Q,
    ...args: Parameters<Queries<K>[Q]>
  ): { data: Data<K, Q> } {
    const target = useTarget();
    return hooks.useSuspenseQuery([database, target], query, ...args) as {
      data: Data<K, Q>;
    };
  }

  /** The database, to call its mutators and `sync`. */
  function useDatabase<K extends Name>(database: K): Opened<Databases[K]> {
    const target = useTarget();
    return hooks.useDatabase([database, target]) as Opened<Databases[K]>;
  }

  /** With no argument, the worst status of all open databases. Given a database, its own. */
  function useSyncStatus(): SyncStatus;
  function useSyncStatus(database: Name): SyncStatus | undefined;
  function useSyncStatus(database?: Name): SyncStatus | undefined {
    const target = useTarget();
    // Both are the same hook underneath, so the order of hooks holds.
    return database === undefined
      ? hooks.useSyncStatus()
      : hooks.useSyncStatus([database, target]);
  }

  return { useDatabase, useQuery, useSession, useSuspenseQuery, useSyncStatus };
}

/**
 * A database that can be called before it's open. A component gets it while rendering, but a
 * database is opened in an effect, which runs later.
 */
function waitingDatabase(definition: DatabaseDefinition) {
  const first = Promise.withResolvers<Handle<DatabaseDefinition>>();
  let opened = first.promise;
  const remote = (group: "queries" | "mutators", on: "query" | "mutate") =>
    Object.fromEntries(
      Object.keys(definition[group]).map((name) => [
        name,
        async (...args: unknown[]) => (await opened)[on][name]!(...args),
      ]),
    );
  const db: Opened<DatabaseDefinition> = {
    query: remote("queries", "query"),
    mutate: remote("mutators", "mutate"),
    sync: async () => (await opened).sync(),
  };
  return {
    db,
    /** Called each time the effect opens the database. Later calls go to the latest handle. */
    open(handle: Handle<DatabaseDefinition>) {
      first.resolve(handle);
      opened = Promise.resolve(handle);
    },
  };
}

/**
 * Plain data as a string, the same for equal values whatever the order of their keys.
 * Throws for what isn't plain data, such as a `Date` or a click event passed by mistake.
 */
function keyOf(value: unknown, query: string): string {
  if (value === undefined) return "undefined";
  if (value === null || ["boolean", "number", "string"].includes(typeof value))
    return JSON.stringify(value);
  if (Array.isArray(value))
    return `[${value.map((item) => keyOf(item, query)).join()}]`;
  if (isPlainObject(value)) {
    const fields = Object.keys(value)
      .sort()
      .map((name) => `${JSON.stringify(name)}:${keyOf(value[name], query)}`);
    return `{${fields.join()}}`;
  }
  const kind =
    typeof value === "object" ? value.constructor?.name : typeof value;
  throw dbError(
    "invalid",
    `the query "${query}" was given a ${kind}: its arguments must be plain data (strings, numbers, booleans, null, arrays and plain objects)`,
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * `next`, with each part that equals the same part of `old` replaced by that part of `old`.
 * So a reload changes only the objects whose contents changed, and a memoized row whose record is
 * the same doesn't render again. Returns `old` itself if nothing changed.
 * Only arrays and plain objects are compared inside. Anything else is equal only if it is the same.
 */
function sharing(old: unknown, next: unknown): unknown {
  if (Object.is(old, next)) return old;
  if (Array.isArray(old) && Array.isArray(next)) {
    const shared = next.map((item, i) => sharing(old[i], item));
    const same =
      old.length === next.length && shared.every((item, i) => item === old[i]);
    return same ? old : shared;
  }
  if (isPlainObject(old) && isPlainObject(next)) {
    const names = Object.keys(next);
    const shared = Object.fromEntries(
      names.map((name) => [name, sharing(old[name], next[name])]),
    );
    const same =
      Object.keys(old).length === names.length &&
      names.every(
        (name) => Object.hasOwn(old, name) && shared[name] === old[name],
      );
    return same ? old : shared;
  }
  return next;
}
