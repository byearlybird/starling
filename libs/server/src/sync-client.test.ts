import {
  memory,
  open,
  sync,
  type FileAdapter,
  type SyncReply,
} from "@starlingdb/core";
import { createAccountKey } from "@sync/account-key";
import {
  connect,
  LOCAL,
  OtherAccountError,
  type Connection,
  type DataHandle,
  type DataTarget,
} from "@byearlybird/starling-client";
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
  }),
});
afterAll(() => {
  server.stop(true);
  rmSync(usersDir, { recursive: true });
});

const password = "a long enough password";

type Notes = DataHandle & {
  add: (id: string) => Promise<void>;
  ids: () => Promise<string[]>;
};

/** A browser that keeps its files and storage when its page loads again. */
function createDevice() {
  const adapter = memory();
  const stored = new Map<string, string>();
  const storage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  };

  function loadPage() {
    const connection = connect({
      app: "notes",
      url: server.url.href,
      storage,
    });
    const openNotes = (target: DataTarget): Notes =>
      openFile(
        connection.openOptions(target, { file: "notes", database: "notes" }),
        connection.fetch,
        adapter,
      );
    const account = connection.openAccount({
      open: openNotes,
      join: async (local, joined) => {
        await joined.sync();
        for (const id of await local.ids()) await joined.add(id);
      },
    });
    return {
      account,
      fetch: connection.fetch,
      notes: () => openNotes(account.session.target),
      openNotes,
    };
  }
  return { loadPage };
}

/** Stands in for the client's `worker` entry, which has no way to pass a `fetch` without a worker. */
function openFile(
  options: ReturnType<Connection["openOptions"]>,
  fetch: Connection["fetch"],
  adapter: FileAdapter,
): Notes {
  const db = open<{ notes: { isNote: boolean } }>(options.file, { adapter });
  return {
    async sync() {
      if (!options.sync) return;
      const { url } = options.sync;
      await sync(await db, async (request) => {
        const response = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(request),
        });
        if (!response.ok) throw new Error(`Refused with ${response.status}`);
        return response.json() as Promise<SyncReply>;
      });
    },
    close: async () => (await db).close(),
    async destroy() {
      await (await db).close();
      await adapter.remove(options.file);
    },
    add: async (id) =>
      (await db).use((notes) => void notes.insert("notes", id, { isNote: true })),
    ids: async () =>
      (await db).use((notes) => notes.query("notes").map(({ id }) => id)),
  };
}

type Page = ReturnType<ReturnType<typeof createDevice>["loadPage"]>;

async function signUp({ account }: Page, email: string) {
  await account.signUp(email, await createAccountKey({ email, password }));
}

test.concurrent("what a device made signed out joins the account, and reaches the user's other device", async () => {
  const email = "join@example.com";
  const first = createDevice().loadPage();
  await first.notes().add("made-signed-out");
  await signUp(first, email);

  expect(first.account.session).toMatchObject({
    kind: "signed-in",
    user: { email },
  });
  await first.notes().sync();
  expect(await first.openNotes(LOCAL).ids()).toEqual([]);

  const second = createDevice().loadPage();
  await second.account.signIn({ email, password });
  await second.notes().sync();
  expect(await second.notes().ids()).toEqual(["made-signed-out"]);
  expect(second.account.session.target).toEqual(first.account.session.target);
});

test.concurrent("only Sync gets the user's token", async () => {
  await using elsewhere = Bun.serve({
    port: 0,
    fetch: ({ headers }) =>
      new Response(headers.get("authorization"), { status: 401 }),
  });
  const page = createDevice().loadPage();
  await signUp(page, "token@example.com");

  const response = await page.fetch(elsewhere.url.href, {
    method: "POST",
    headers: {},
    body: "",
  });
  expect(await response.text()).toBe("");
  expect(page.account.session.kind).toBe("signed-in");
});

test.concurrent("a reload stays signed in, with no word from the server", async () => {
  const device = createDevice();
  const page = device.loadPage();
  await signUp(page, "reload@example.com");

  const reloaded = device.loadPage();
  expect(reloaded.account.session).toEqual(page.account.session);
});

test.concurrent("signing out deletes the device's copy, and leaves the synced one", async () => {
  const email = "sign-out@example.com";
  const device = createDevice();
  const page = device.loadPage();
  await signUp(page, email);
  const { target } = page.account.session;
  await page.notes().add("synced");
  expect(await page.account.hasUnsyncedChanges()).toBe(false);

  await page.account.signOut();
  expect(page.account.session).toEqual({
    kind: "signed-out",
    target: LOCAL,
  });
  expect(await page.openNotes(target).ids()).toEqual([]);
  expect(device.loadPage().account.session).toEqual({
    kind: "signed-out",
    target: LOCAL,
  });

  await page.account.signIn({ email, password });
  await page.notes().sync();
  expect(await page.notes().ids()).toEqual(["synced"]);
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

  await notes.add("unsynced");
  expect(await page.account.hasUnsyncedChanges()).toBe(true);
  expect(page.account.session).toMatchObject({ kind: "ended" });
  expect(device.loadPage().account.session).toMatchObject({ kind: "ended" });

  // The file that was open all along syncs again.
  await page.account.signIn(next);
  await notes.sync();
  expect(page.account.session.target).toBe(target);
  await elsewhere.notes().sync();
  expect(await elsewhere.notes().ids()).toEqual(["unsynced"]);
});

test.concurrent("nobody else can sign in over data that's still on the device", async () => {
  await signUp(createDevice().loadPage(), "grace@example.com");
  const page = createDevice().loadPage();
  await signUp(page, "ada@example.com");
  await page.notes().add("ada's");
  const { session } = page.account;

  await expect(
    page.account.signIn({ email: "grace@example.com", password }),
  ).rejects.toThrow(OtherAccountError);
  await expect(signUp(page, "new@example.com")).rejects.toThrow(OtherAccountError);
  expect(page.account.session).toEqual(session);
  expect(await page.notes().ids()).toEqual(["ada's"]);
});

test.concurrent("deleting the account needs the password, and deletes the device's copy", async () => {
  const email = "delete@example.com";
  const page = createDevice().loadPage();
  await signUp(page, email);
  const { target } = page.account.session;
  await page.notes().add("note");

  await expect(page.account.deleteAccount("the wrong password")).rejects.toThrow(
    "Wrong email or password",
  );
  expect(await page.notes().ids()).toEqual(["note"]);

  await page.account.deleteAccount(password);
  expect(page.account.session).toEqual({
    kind: "signed-out",
    target: LOCAL,
  });
  expect(await page.openNotes(target).ids()).toEqual([]);
  await expect(page.account.signIn({ email, password })).rejects.toThrow(
    "Wrong email or password",
  );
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
    await notes().add("note");
    await expect(notes().sync()).rejects.toThrow();
    await expect(account.deleteAccount(password)).rejects.toMatchObject({
      code: "UNREACHABLE",
    });
    expect(account.session.kind).toBe("signed-in");

    await account.signOut();
    expect(await openNotes(target).ids()).toEqual([]);
    expect(device.loadPage().account.session.kind).toBe("signed-out");
  } finally {
    globalThis.fetch = realFetch;
  }
});
