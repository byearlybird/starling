import type { Controls, OpenOptions, SyncFetch } from "./worker";
import {
  deriveFieldKey,
  derivePasswordKeys,
  rewrapAccountKey,
  unwrapAccountKey,
  type Login,
  type NewAccount,
} from "@sync/account-key";
import type { Session as ServerSession, User } from "@sync/contract/auth";
import { API_PATH, DATABASES_PATH, syncPath } from "@sync/contract/paths";
import { bearer, createApi } from "./api";
import {
  fileName,
  LOCAL,
  targetOf,
  type AccountTarget,
  type DataTarget,
  type LocalTarget,
} from "./data-target";
import {
  readSavedAccount,
  writeSavedAccount,
  type AccountStorage,
  type SavedAccount,
} from "./saved-account";

export type ConnectOptions = {
  /**
   * Names the app. The user's field key is made from it, so changing it locks every user out of
   * what they encrypted. Two apps with one name share a key.
   */
  app: string;
  /** Sync's public address, such as https://sync.example.com. */
  url: string;
  /** Keeps the user signed in. Defaults to `localStorage`. */
  storage?: AccountStorage;
};

export type SyncedFile = {
  /** Names the file on the device. An account's file adds its user's ID. */
  file: string;
  /** Names the database in Sync: up to 64 lowercase letters, digits, `-` and `_`. */
  database: string;
  /**
   * A file syncs when it opens and after each write here. To hear of other devices' writes it
   * polls, or with "on-demand" waits for the app to call `sync()`.
   */
  syncs?: "polling" | "on-demand";
};

/** A StarlingDB handle, or an app's own over several. */
export type DataHandle = Pick<Controls, "sync" | "close" | "destroy">;

export type AppData<Db extends DataHandle> = {
  open: (target: DataTarget) => Db;
  /**
   * For an app that works with nobody signed in. Signing in calls this to copy what `local` holds
   * into the account, then deletes `local`. It may run again after a failure, so it has to leave
   * what `account` already holds as it is. On a new device that's nothing until `account.sync()`.
   */
  join?: (local: Db, account: Db) => Promise<void>;
};

/** Who is signed in, and as `target`, which files to show. */
export type Session =
  | { readonly kind: "signed-out"; readonly target: LocalTarget }
  /** Works offline too, so Sync may not have confirmed it since the page loaded. */
  | {
      readonly kind: "signed-in";
      readonly user: User;
      readonly target: AccountTarget;
    }
  /**
   * Sync refused the user's token: it expired, or their login changed elsewhere. The data stays and
   * can be edited, but doesn't sync until they sign in again.
   */
  | {
      readonly kind: "ended";
      readonly user: User;
      readonly target: AccountTarget;
    };

export type LoginChange = {
  currentPassword: string;
  /** What's left out stays the same. */
  email?: string;
  password?: string;
};

/**
 * Every action rejects with an `ORPCError` if Sync refuses it, with a message fit to show. If Sync
 * can't be reached, its `code` is `UNREACHABLE`.
 */
export type Account = {
  /** The same object until it changes, and its `target` the same until the user changes. */
  readonly session: Session;
  /** Tells of a new `session`. Returns a function that stops the listener. */
  subscribe: (listener: () => void) => () => void;
  /** Pass what `createAccountKey` made, once the user has saved its recovery code. */
  signUp: (email: string, account: NewAccount) => Promise<void>;
  /** Rejects with an `OtherAccountError` if the device still holds someone else's data. */
  signIn: (login: Login) => Promise<void>;
  /** Signs the user out on their other devices. */
  changeLogin: (change: LoginChange) => Promise<void>;
  /** Whether signing out would lose changes. True whenever Sync can't be reached to ask. */
  hasUnsyncedChanges: () => Promise<boolean>;
  /**
   * Deletes this device's copy of the data, synced or not. Works offline too, but then the token this
   * device had stays good until it expires.
   */
  signOut: () => Promise<void>;
  /** Deletes the account and its synced data, in every app, and this device's copy. */
  deleteAccount: (password: string) => Promise<void>;
};

export type Connection = {
  /**
   * For `createClient`'s `fetch`. It sends the token of the moment, so a file stays open when the
   * token changes. Databases that sync elsewhere can use it too: only Sync gets the token.
   */
  fetch: SyncFetch;
  /** For `createClient`'s `open`. */
  openOptions: (target: DataTarget, file: SyncedFile) => OpenOptions;
  /** Call it once per page. */
  openAccount: <Db extends DataHandle>(data: AppData<Db>) => Account;
};

export class OtherAccountError extends Error {
  constructor(readonly user: User) {
    super(
      `This device still holds data from ${user.email}. Sign in as them, or sign out to delete it.`,
    );
    this.name = "OtherAccountError";
  }
}

const POLL_MS = 5000;

/**
 * An app's side of Sync. StarlingDB's client takes its `fetch` and `openOptions`, and `openAccount`
 * takes the databases that client opens, so make the client between the two.
 */
export function connect({
  app,
  url,
  storage = localStorage,
}: ConnectOptions): Connection {
  const api = createApi(url);
  const storageKey = `${app}:account`;
  const databasesUrl = new URL(`${API_PATH}${DATABASES_PATH}/`, url).href;
  const readSaved = () => readSavedAccount(storage, storageKey);

  let saved = readSaved();
  /** Lets an account's files sync while `join` runs, before the account is saved. */
  let joiningToken: string | null = null;
  let session = sessionOf(saved, LOCAL);
  const listeners = new Set<() => void>();

  function show(next: SavedAccount | null): void {
    saved = next;
    session = sessionOf(next, session.target);
    for (const listener of [...listeners]) listener();
  }

  function save(next: SavedAccount): void {
    writeSavedAccount(storage, storageKey, next);
    show(next);
  }

  function endSession(refusedToken: string): void {
    if (saved?.token !== refusedToken) return;
    // Another tab may have signed in again, or out, since.
    const latest = readSaved();
    if (latest?.token === refusedToken) save({ ...latest, token: null });
    else show(latest);
  }

  // Browsers send this only to the other tabs. The key is null when everything was cleared.
  globalThis.window?.addEventListener("storage", ({ key }) => {
    if (key === storageKey || key === null) show(readSaved());
  });

  return {
    async fetch(requestUrl, init) {
      if (!requestUrl.startsWith(databasesUrl)) return fetch(requestUrl, init);
      const token = joiningToken ?? saved?.token;
      if (!token) throw new Error("Nobody is signed in to sync");
      const response = await fetch(requestUrl, {
        ...init,
        headers: { ...init.headers, ...bearer(token) },
      });
      if (response.status === 401) endSession(token);
      return response;
    },

    openOptions(target, { file, database, syncs = "polling" }) {
      const path = fileName(file, target);
      if (target.kind === "local") return { file: path };
      return {
        file: path,
        sync: {
          url: new URL(API_PATH + syncPath(database), url).href,
          pollMs: syncs === "polling" ? POLL_MS : undefined,
        },
      };
    },

    openAccount({ open, join }) {
      async function startSession(
        { user, token }: ServerSession,
        accountKey: CryptoKey,
      ): Promise<void> {
        const held = readSaved();
        if (held && held.user.id !== user.id) {
          await tryRevokeToken(token);
          throw new OtherAccountError(held.user);
        }
        const fieldKey = await deriveFieldKey(accountKey, app);
        const next = { user, token, fieldKey: fieldKey.toBase64() };
        if (held || !join) return save(next);

        const local = open(LOCAL);
        joiningToken = token;
        const joined = open(targetOf(next));
        try {
          await join(local, joined);
        } finally {
          joiningToken = null;
          await Promise.all([local.close(), joined.close()]);
        }
        // Before deleting the local files, so the app has let go of them.
        save(next);
        await open(LOCAL).destroy();
      }

      async function removeData(): Promise<void> {
        // Left over if the page closed while signing in.
        if (join) await open(LOCAL).destroy();
        const { target } = session;
        // Before deleting the files, so the app has let go of them. The account stays in storage
        // until they're gone, so if that fails the user can sign out again after a reload.
        show(null);
        await open(target).destroy();
        storage.removeItem(storageKey);
      }

      /** If Sync can't be reached, the token expires by itself. */
      async function tryRevokeToken(token: string): Promise<void> {
        await api.auth
          .signOut(undefined, { context: { token } })
          .catch(console.warn);
      }

      function readUser(): User {
        if (!saved) throw new Error("Nobody is signed in");
        return saved.user;
      }

      return {
        get session() {
          return session;
        },
        subscribe(listener) {
          listeners.add(listener);
          return () => void listeners.delete(listener);
        },

        async signUp(email, { keys, accountKey }) {
          // Checked first, or the account would be made and then not signed in to.
          const held = readSaved();
          if (held) throw new OtherAccountError(held.user);
          await startSession(
            await api.auth.signUp({ email, ...keys }),
            accountKey,
          );
        },

        async signIn(login) {
          const { authKey, wrappingKey } = await derivePasswordKeys(login);
          const started = await api.auth.signIn({ email: login.email, authKey });
          await startSession(
            started,
            await unwrapAccountKey(started.wrappedKey, wrappingKey),
          );
        },

        async changeLogin({ currentPassword, email, password }) {
          const user = readUser();
          const { authKey, wrappingKey } = await derivePasswordKeys({
            email: user.email,
            password: currentPassword,
          });
          const current = { email: user.email, authKey };
          // For the wrapped key. The change revokes the token that comes with it.
          const { wrappedKey } = await api.auth.signIn(current);
          // A new email needs new keys as much as a new password does.
          const login = {
            email: email ?? user.email,
            password: password ?? currentPassword,
          };
          const keys = await rewrapAccountKey({ wrappedKey, wrappingKey, login });
          await startSession(
            await api.auth.changeCredentials({
              current,
              next: { email: login.email, ...keys },
            }),
            await unwrapAccountKey(wrappedKey, wrappingKey),
          );
        },

        async hasUnsyncedChanges() {
          if (session.kind === "signed-out") return false;
          const db = open(session.target);
          try {
            // StarlingDB keeps no list of what it has yet to send, so being in step is the only proof.
            await db.sync();
            return false;
          } catch {
            return true;
          } finally {
            await db.close();
          }
        },

        async signOut() {
          readUser();
          if (saved?.token) await tryRevokeToken(saved.token);
          await removeData();
        },

        async deleteAccount(password) {
          const { email } = readUser();
          const { authKey } = await derivePasswordKeys({ email, password });
          await api.auth.deleteAccount({ email, authKey });
          await removeData();
        },
      };
    },
  };
}

/** Keeps the current target if it's still right, so that the app doesn't open its files again. */
function sessionOf(saved: SavedAccount | null, current: DataTarget): Session {
  if (!saved) return { kind: "signed-out", target: LOCAL };
  const { user, token, fieldKey } = saved;
  const isSameData =
    current.kind === "account" &&
    current.userId === user.id &&
    current.fieldKey === fieldKey;
  const target = isSameData ? current : targetOf(saved);
  return { kind: token ? "signed-in" : "ended", user, target };
}
