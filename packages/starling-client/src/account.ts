import {
  derivePasswordKeys,
  rewrapAccountKey,
  unwrapAccountKey,
  type AccountKey,
  type Login,
  type NewAccount,
} from "@starling/account-key";
import type { Session as ServerSession, User } from "@starling/contract/auth";
import { bearer, createApi } from "./api";
import {
  readOrStartCopy,
  SAVED_COPY_KEY,
  startSignedOutCopy,
  type AccountCopy,
  type AccountStorage,
  type SavedCopy,
} from "./saved-copy";
import type { SyncFetch } from "./worker/http";

export type Session =
  | { readonly kind: "signed-out" }
  /** Works offline too, so Starling may not have confirmed it since the page loaded. */
  | {
      readonly kind: "signed-in";
      readonly user: User;
      /**
       * For requests to the app's own backend, which asks Starling whose it is. Read it for each
       * request, as it changes. Anyone who holds it can sync as the user, so send it nowhere else.
       */
      readonly token: string;
    }
  /**
   * Starling refused the user's token: it expired, or their login changed elsewhere. The data stays
   * and can be edited, but doesn't sync until they sign in again.
   */
  | { readonly kind: "ended"; readonly user: User };

export type LoginChange = {
  currentPassword: string;
  /** What's left out stays the same. */
  email?: string;
  password?: string;
};

/**
 * Every action rejects with a `StarlingError` if Starling refuses it, or with the `code`
 * `UNREACHABLE` if it can't be reached. `describeError` gives the message to show.
 */
export type Account = {
  /** The same object until it changes. */
  readonly session: Session;
  /** Tells of a new `session`. Returns a function that stops the listener. */
  subscribe: (listener: () => void) => () => void;
  /**
   * Pass what `createAccountKey` made, once the user has saved its recovery code. Moves what the
   * device made signed out into the account, as `signIn` does.
   */
  signUp: (email: string, account: NewAccount) => Promise<void>;
  /**
   * Moves what the device made signed out into the account, where a record that the account already
   * has, or has deleted, stays as it is. Rejects with an `OtherAccountError` if the device still
   * holds someone else's data.
   */
  signIn: (login: Login) => Promise<void>;
  /** Signs the user out on their other devices. */
  changeLogin: (change: LoginChange) => Promise<void>;
  /** Whether signing out would lose changes. True whenever Starling can't be reached to ask. */
  hasUnsyncedChanges: () => Promise<boolean>;
  /**
   * Deletes this device's copy of the data, synced or not. A file that can't be deleted goes when
   * the app next loads. Works offline too, but then the token this device had stays good until it
   * expires.
   */
  signOut: () => Promise<void>;
  /** Deletes the account and its synced data, and this device's copy. */
  deleteAccount: (password: string) => Promise<void>;
};

export class OtherAccountError extends Error {
  constructor(readonly user: User) {
    super(
      `This device still holds data from ${user.email}. Sign in as them, or sign out to delete it.`,
    );
    this.name = "OtherAccountError";
  }
}

export type DeviceDatabases = {
  closeAll: () => Promise<void>;
  /** Adds what `from` holds to `to`, and to its account in Starling. */
  merge: (from: SavedCopy, to: AccountCopy) => Promise<void>;
  /** Rejects if any of the copy's databases can't be brought in step with Starling. */
  sync: (copy: SavedCopy) => Promise<void>;
  /** Deletes the files of every copy but the saved one. Never rejects. */
  removeOldFiles: () => Promise<void>;
};

/** `databases` is only called by what this returns, so it may use a client made afterwards. */
export function createAccount({
  url,
  storage,
  databases,
}: {
  url: string;
  storage: AccountStorage;
  databases: DeviceDatabases;
}): {
  account: Account;
  /** Another tab may have saved another since, which this one hears of a moment later. */
  readShownCopy: () => SavedCopy;
  /** Sends the token of the moment, so a database stays open when the token changes. */
  fetch: SyncFetch;
} {
  const api = createApi(url);
  let shown = readOrStartCopy(storage);
  let session = sessionOf(shown);
  /** Lets a new copy sync while it's filled, before it's saved. */
  let joiningToken: string | null = null;
  const listeners = new Set<() => void>();

  /** Resolves once the files of a copy that this replaces are deleted. */
  async function show(next: SavedCopy): Promise<void> {
    const isSameCopy = next.copyId === shown.copyId;
    // Before anyone hears of the new copy, so that all that's open belongs to the old one.
    const closed = isSameCopy ? null : databases.closeAll();
    shown = next;
    session = sessionOf(next);
    for (const listener of [...listeners]) listener();
    if (closed === null) return;
    await closed;
    await databases.removeOldFiles();
  }

  function write(copy: SavedCopy): void {
    storage.setItem(SAVED_COPY_KEY, JSON.stringify(copy));
  }

  function save(next: SavedCopy): Promise<void> {
    write(next);
    return show(next);
  }

  function endSession(refusedToken: string): void {
    if (shown.account?.token !== refusedToken) return;
    // Another tab may have signed in again, or out, since.
    const latest = readOrStartCopy(storage);
    if (latest.account?.token !== refusedToken) void show(latest);
    else void save({ ...latest, account: { ...latest.account, token: null } });
  }

  // Browsers send this only to the other tabs. The key is null when everything was cleared.
  globalThis.window?.addEventListener("storage", ({ key }) => {
    if (key === SAVED_COPY_KEY || key === null)
      void show(readOrStartCopy(storage));
  });

  async function startSession(
    { user, token }: ServerSession,
    accountKey: AccountKey,
  ): Promise<void> {
    const held = readOrStartCopy(storage);
    const account = { user, token, accountKey: accountKey.toBase64() };
    if (held.account?.user.id === user.id) return save({ ...held, account });
    if (held.account) {
      await tryRevokeToken(token);
      throw new OtherAccountError(held.account.user);
    }

    const joined = {
      copyId: crypto.randomUUID(),
      account,
      joiningCopyId: null,
    };
    // Before it has any files, or another tab would delete them as an old copy's.
    write({ ...held, joiningCopyId: joined.copyId });
    joiningToken = token;
    try {
      await databases.merge(held, joined);
      const latest = readOrStartCopy(storage);
      const isInterrupted =
        latest.copyId !== held.copyId || latest.joiningCopyId !== joined.copyId;
      if (isInterrupted) throw new Error("Another tab signed in meanwhile");
    } catch (error) {
      await tryRevokeToken(token);
      const latest = readOrStartCopy(storage);
      if (latest.joiningCopyId === joined.copyId)
        write({ ...latest, joiningCopyId: null });
      await databases.removeOldFiles();
      throw error;
    } finally {
      joiningToken = null;
    }
    await save(joined);
  }

  /** If Starling can't be reached, the token expires by itself. */
  async function tryRevokeToken(token: string): Promise<void> {
    await api.auth
      .signOut(undefined, { context: { token } })
      .catch(console.warn);
  }

  function readAccount() {
    if (!shown.account) throw new Error("Nobody is signed in");
    return shown.account;
  }

  return {
    readShownCopy: () => shown,

    async fetch(requestUrl, init) {
      const token = joiningToken ?? shown.account?.token;
      if (!token) throw new Error("Nobody is signed in to sync");
      const response = await fetch(requestUrl, {
        ...init,
        headers: { ...init.headers, ...bearer(token) },
      });
      if (response.status === 401) endSession(token);
      return response;
    },

    account: {
      get session() {
        return session;
      },
      subscribe(listener) {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },

      async signUp(email, { keys, accountKey }) {
        // Checked first, or the account would be made and then not signed in to.
        const held = readOrStartCopy(storage);
        if (held.account) throw new OtherAccountError(held.account.user);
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
        const { user } = readAccount();
        const { authKey, wrappingKey } = await derivePasswordKeys({
          email: user.email,
          password: currentPassword,
        });
        const current = { email: user.email, authKey };
        // For the wrapped key. The change revokes the token that comes with it.
        const { wrappedKey, token } = await api.auth.signIn(current);
        const accountKey = await unwrapAccountKey(wrappedKey, wrappingKey);
        // A new email needs new keys as much as a new password does.
        const login = {
          email: email ?? user.email,
          password: password ?? currentPassword,
        };
        const keys = await rewrapAccountKey(accountKey, login);
        const changed = await api.auth
          .changeCredentials({ current, next: { email: login.email, ...keys } })
          .catch(async (error: unknown) => {
            await tryRevokeToken(token);
            throw error;
          });
        await startSession(changed, accountKey);
      },

      async hasUnsyncedChanges() {
        if (!shown.account) return false;
        try {
          // StarlingDB keeps no list of what it has yet to send, so being in step is the only proof.
          await databases.sync(shown);
          return false;
        } catch {
          return true;
        }
      },

      async signOut() {
        const { token } = readAccount();
        if (token) await tryRevokeToken(token);
        await save(startSignedOutCopy());
      },

      async deleteAccount(password) {
        const { email } = readAccount().user;
        const { authKey } = await derivePasswordKeys({ email, password });
        await api.auth.deleteAccount({ email, authKey });
        await save(startSignedOutCopy());
      },
    },
  };
}

function sessionOf({ account }: SavedCopy): Session {
  if (!account) return { kind: "signed-out" };
  const { user, token } = account;
  return token ? { kind: "signed-in", user, token } : { kind: "ended", user };
}
