import { memory } from "@byearlybird/starling-db";
import { createAccountKey } from "@starling/account-key";
import {
  createAccount,
  createStarlingClient,
  LOCAL,
  OtherAccountError,
  type DataHandle,
  type DataTarget,
} from "@byearlybird/starling-client";
import {
  createClient,
  defineDatabase,
  type Handle,
} from "@byearlybird/starling-client/worker";
import { memoryWorker } from "@byearlybird/starling-client/worker/memory";
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createApiRoutes } from "./api";
import { openDatabase } from "./user-store";

// `@byearlybird/starling-client` against the real server, as the two have to agree on when a token is good.

const usersDir = mkdtempSync(path.join(tmpdir(), "sync-client-"));
const server = Bun.serve({
  port: 0,
  routes: createApiRoutes({
    db: openDatabase(":memory:"),
    usersDir,
    adminPassword: "correct horse battery",
    secureCookie: true,
    trustProxy: null,
    allowedOrigins: "*",
    dashboardName: "Starling",
  }),
});
afterAll(() => {
  server.stop(true);
  rmSync(usersDir, { recursive: true });
});

const password = "a long enough password";

const databases = {
  notes: defineDatabase<{ notes: { isNote: boolean } }>()({
    queries: {
      ids: (tx) => tx.query("notes").map(({ id }) => id),
    },
    mutators: {
      add: (tx, id: string) => tx.insert("notes", id, { isNote: true }),
    },
  }),
};

function createStorage() {
  const stored = new Map<string, string>();
  return {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  };
}

/** A browser that keeps its files and storage when its page loads again. */
function createDevice() {
  const adapter = memory();
  const storage = createStorage();

  function loadPage() {
    const { client, account } = createStarlingClient(databases, {
      app: "notes",
      url: server.url.href,
      storage,
      worker: () => memoryWorker(databases, adapter),
      // A test syncs when it means to.
      files: { notes: { syncs: "on-demand" } },
      join: async (local, joined) => {
        await joined.notes.sync();
        for (const id of await local.notes.query.ids()) {
          await joined.notes.mutate.add(id);
        }
      },
    });
    const openNotes = (target: DataTarget) => client.open("notes", target);
    return {
      account,
      notes: () => openNotes(account.session.target),
      openNotes,
    };
  }
  return { loadPage };
}

type Page = ReturnType<ReturnType<typeof createDevice>["loadPage"]>;

async function signUp({ account }: Page, email: string) {
  await account.signUp(email, await createAccountKey({ email, password }));
}

test.concurrent("what a device made signed out joins the account, and reaches the user's other device", async () => {
  const email = "join@example.com";
  const first = createDevice().loadPage();
  await first.notes().mutate.add("made-signed-out");
  await signUp(first, email);

  expect(first.account.session).toMatchObject({
    kind: "signed-in",
    user: { email },
  });
  await first.notes().sync();
  expect(await first.openNotes(LOCAL).query.ids()).toEqual([]);

  const second = createDevice().loadPage();
  await second.account.signIn({ email, password });
  await second.notes().sync();
  expect(await second.notes().query.ids()).toEqual(["made-signed-out"]);
  expect(second.account.session.target).toEqual(first.account.session.target);
});

test.concurrent("the server holds private fields only as ciphertext, which the user's other device reads", async () => {
  const diary = {
    diary: defineDatabase<{ pages: { day: string; text: string } }>()({
      privateFields: { pages: ["text"] },
      queries: { all: (tx) => tx.query("pages") },
      mutators: {
        add: (tx, day: string, text: string) =>
          tx.insert("pages", day, { day, text }),
      },
    }),
  };
  const loadPage = () =>
    createStarlingClient(diary, {
      app: "diary",
      url: server.url.href,
      storage: createStorage(),
      worker: () => memoryWorker(diary),
      files: { diary: { syncs: "on-demand" } },
    });
  const email = "private@example.com";
  const first = loadPage();
  await first.account.signUp(email, await createAccountKey({ email, password }));
  const { target } = first.account.session;
  if (target.kind !== "account") throw new Error("expected to be signed in");
  const written = first.client.open("diary", target);
  await written.mutate.add("2026-09-01", "met Grace");
  await written.sync();

  const file = Bun.file(`${usersDir}/${target.userId}/diary.starling`);
  const held = new TextDecoder("latin1").decode(await file.bytes());
  expect(held).toContain("2026-09-01");
  expect(held).not.toContain("Grace");

  const second = loadPage();
  await second.account.signIn({ email, password });
  const read = second.client.open("diary", second.account.session.target);
  await read.sync();
  expect(await read.query.all()).toEqual([
    { id: "2026-09-01", values: { day: "2026-09-01", text: "met Grace" } },
  ]);
});

test.concurrent("a reload stays signed in, with no word from the server", async () => {
  const device = createDevice();
  const page = device.loadPage();
  await signUp(page, "reload@example.com");

  const reloaded = device.loadPage();
  expect(reloaded.account.session).toEqual(page.account.session);
});

test.concurrent("the session's token tells an app's own backend who the user is", async () => {
  const page = createDevice().loadPage();
  await signUp(page, "backend@example.com");
  const { session } = page.account;
  if (session.kind !== "signed-in") throw new Error("Expected to be signed in");

  const askWhose = () =>
    fetch(new URL("/api/auth/user", server.url), {
      headers: { authorization: `Bearer ${session.token}` },
    });
  const reply = await askWhose();
  expect(await reply.json()).toEqual({ user: session.user });

  await page.account.signOut();
  expect((await askWhose()).status).toBe(401);
});

test.concurrent("signing out deletes the device's copy, and leaves the synced one", async () => {
  const email = "sign-out@example.com";
  const device = createDevice();
  const page = device.loadPage();
  await signUp(page, email);
  const { target } = page.account.session;
  await page.notes().mutate.add("synced");
  expect(await page.account.hasUnsyncedChanges()).toBe(false);

  await page.account.signOut();
  expect(page.account.session).toEqual({
    kind: "signed-out",
    target: LOCAL,
  });
  expect(await page.openNotes(target).query.ids()).toEqual([]);
  expect(device.loadPage().account.session).toEqual({
    kind: "signed-out",
    target: LOCAL,
  });

  await page.account.signIn({ email, password });
  await page.notes().sync();
  expect(await page.notes().query.ids()).toEqual(["synced"]);
});

test.concurrent("a login changed elsewhere ends the session, which keeps its data until they sign in again", async () => {
  const email = "change@example.com";
  const next = { email: "changed@example.com", password: "another long password" };
  const device = createDevice();
  const page = device.loadPage();
  await signUp(page, email);
  const { target } = page.account.session;
  const notes = page.notes();

  const elsewhere = createDevice().loadPage();
  await elsewhere.account.signIn({ email, password });
  await elsewhere.account.changeLogin({ currentPassword: password, ...next });
  await elsewhere.notes().sync();
  expect(elsewhere.account.session).toMatchObject({
    kind: "signed-in",
    user: { email: next.email },
  });

  await notes.mutate.add("unsynced");
  expect(await page.account.hasUnsyncedChanges()).toBe(true);
  expect(page.account.session).toMatchObject({ kind: "ended" });
  expect(device.loadPage().account.session).toMatchObject({ kind: "ended" });

  // The file that was open all along syncs again.
  await page.account.signIn(next);
  await notes.sync();
  expect(page.account.session.target).toBe(target);
  await elsewhere.notes().sync();
  expect(await elsewhere.notes().query.ids()).toEqual(["unsynced"]);
});

test.concurrent("nobody else can sign in over data that's still on the device", async () => {
  await signUp(createDevice().loadPage(), "grace@example.com");
  const page = createDevice().loadPage();
  await signUp(page, "ada@example.com");
  await page.notes().mutate.add("ada's");
  const { session } = page.account;

  await expect(
    page.account.signIn({ email: "grace@example.com", password }),
  ).rejects.toThrow(OtherAccountError);
  await expect(signUp(page, "new@example.com")).rejects.toThrow(OtherAccountError);
  expect(page.account.session).toEqual(session);
  expect(await page.notes().query.ids()).toEqual(["ada's"]);
});

test.concurrent("deleting the account needs the password, and deletes the device's copy", async () => {
  const email = "delete@example.com";
  const page = createDevice().loadPage();
  await signUp(page, email);
  const { target } = page.account.session;
  await page.notes().mutate.add("note");

  await expect(page.account.deleteAccount("the wrong password")).rejects.toThrow(
    "Wrong email or password",
  );
  expect(await page.notes().query.ids()).toEqual(["note"]);

  await page.account.deleteAccount(password);
  expect(page.account.session).toEqual({
    kind: "signed-out",
    target: LOCAL,
  });
  expect(await page.openNotes(target).query.ids()).toEqual([]);
  await expect(page.account.signIn({ email, password })).rejects.toThrow(
    "Wrong email or password",
  );
});

const folderDatabases = { list: databases.notes, folder: databases.notes };

type NotesHandle = Handle<typeof databases.notes>;
type Folders = DataHandle & {
  list: NotesHandle;
  folder: (id: string) => NotesHandle;
};

/** An app with a database for each folder, and one that lists them. */
function loadFoldersPage() {
  const { account, fetch, openOptions } = createAccount<Folders>({
    app: "folders",
    url: server.url.href,
    storage: createStorage(),
    open: openFolders,
    join: async (local, joined) => {
      for (const id of await local.list.query.ids()) {
        await joined.list.mutate.add(id);
        for (const noteId of await local.folder(id).query.ids()) {
          await joined.folder(id).mutate.add(noteId);
        }
      }
    },
  });
  const client = createClient(folderDatabases, {
    worker: () => memoryWorker(folderDatabases),
    fetch,
    open: {
      list: (target: DataTarget) =>
        openOptions(target, {
          file: "list",
          database: "list",
          syncs: "on-demand",
        }),
      folder: ({ target, id }: { target: DataTarget; id: string }) =>
        openOptions(target, {
          file: `folder-${id}`,
          database: id,
          syncs: "on-demand",
        }),
    },
  });

  function openFolders(target: DataTarget): Folders {
    const list = client.open("list", target);
    const opened = new Map<string, NotesHandle>();
    function folder(id: string): NotesHandle {
      const db = opened.get(id) ?? client.open("folder", { target, id });
      opened.set(id, db);
      return db;
    }
    const openListed = async () => (await list.query.ids()).map(folder);
    return {
      list,
      folder,
      async sync() {
        // First, as it may list folders made on other devices.
        await list.sync();
        await Promise.all((await openListed()).map((db) => db.sync()));
      },
      async close() {
        await Promise.all([list, ...opened.values()].map((db) => db.close()));
      },
      async destroy() {
        await Promise.all((await openListed()).map((db) => db.destroy()));
        await list.destroy();
      },
    };
  }
  return { account, openFolders };
}

test.concurrent("an app's databases by ID join the account, sync and are deleted with it", async () => {
  const login = { email: "folders@example.com", password };
  const folderId = crypto.randomUUID();
  const first = loadFoldersPage();
  const local = first.openFolders(LOCAL);
  await local.list.mutate.add(folderId);
  await local.folder(folderId).mutate.add("made-signed-out");
  await local.close();

  await first.account.signUp(login.email, await createAccountKey(login));
  expect(await first.account.hasUnsyncedChanges()).toBe(false);
  expect(await first.openFolders(LOCAL).folder(folderId).query.ids()).toEqual([]);

  const second = loadFoldersPage();
  await second.account.signIn(login);
  const { target } = second.account.session;
  const joined = second.openFolders(target);
  await joined.sync();
  expect(await joined.list.query.ids()).toEqual([folderId]);
  expect(await joined.folder(folderId).query.ids()).toEqual(["made-signed-out"]);

  await second.account.signOut();
  expect(await second.openFolders(target).folder(folderId).query.ids()).toEqual([]);
});

// Not concurrent, as it replaces `fetch` for every test.
test("offline, the session lasts until the user signs out", async () => {
  const device = createDevice();
  await signUp(device.loadPage(), "offline@example.com");
  const realFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(
    () => Promise.reject(new TypeError("Failed to fetch")),
    { preconnect: realFetch.preconnect },
  );
  try {
    const { account, notes, openNotes } = device.loadPage();
    const { target } = account.session;
    await notes().mutate.add("note");
    await expect(notes().sync()).rejects.toThrow();
    await expect(account.deleteAccount(password)).rejects.toMatchObject({
      code: "UNREACHABLE",
    });
    expect(account.session.kind).toBe("signed-in");

    await account.signOut();
    expect(await openNotes(target).query.ids()).toEqual([]);
    expect(device.loadPage().account.session.kind).toBe("signed-out");
  } finally {
    globalThis.fetch = realFetch;
  }
});
