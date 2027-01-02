import { createAccountKey } from "@starling/account-key";
import {
  createStarlingClient,
  OtherAccountError,
} from "@byearlybird/starling-client";
import { defineDatabase } from "@byearlybird/starling-client/worker";
import {
  memoryFiles,
  memoryWorker,
  type Files,
} from "@byearlybird/starling-client/worker/memory";
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createStarling, type BasePath } from "../index";
import { openDatabase } from "./database";
import { listDatabases } from "./user-databases";

// `@byearlybird/starling-client` against the real server, as the two have to agree on when a token is good.

const dataDir = mkdtempSync(path.join(tmpdir(), "starling-client-"));
const starling = createStarling({
  dataDir,
  adminPassword: "correct horse battery",
  secureCookie: true,
  trustProxy: null,
  allowedOrigins: "*",
  dashboardName: "Starling",
});
const server = Bun.serve({
  port: 0,
  fetch: starling.handle,
});
const db = openDatabase(path.join(dataDir, "sync.sqlite"));
afterAll(async () => {
  await server.stop(true);
  starling.close();
  db.close();
  rmSync(dataDir, { recursive: true });
});

const password = "a long enough password";

const Notes = defineDatabase<{ notes: { text: string } }>()({
  privateFields: { notes: ["text"] },
  queries: {
    ids: (tx) => tx.query("notes").map(({ id }) => id),
    text: (tx, id: string) => tx.get("notes", id)?.text,
  },
  mutators: {
    add: (tx, id: string, text = "") => tx.insert("notes", id, { text }),
    remove: (tx, id: string) => tx.delete("notes", id),
  },
});
const databases = { notes: Notes, folder: Notes };

function createStorage() {
  const stored = new Map<string, string>();
  return {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  };
}

/** A browser that keeps its files and storage when its page loads again. */
function createDevice(
  starlingAt: { url: string; basePath?: BasePath } = { url: server.url.href },
) {
  const stored = memoryFiles();
  let beforeNewFile = async (_name: string): Promise<void> => {};
  let isRemoveRefused = false;
  const files: Files = {
    ...stored,
    async use(file, run) {
      const isNew = !(await stored.list()).includes(file);
      if (isNew) await beforeNewFile(file);
      return stored.use(file, run);
    },
    async remove(file) {
      if (isRemoveRefused) throw new Error("the browser refused to delete it");
      return stored.remove(file);
    },
  };
  const storage = createStorage();

  function loadPage() {
    const { client, account } = createStarlingClient(databases, {
      ...starlingAt,
      storage,
      worker: () => memoryWorker(databases, files),
      open: { notes: () => "notes", folder: (id: string) => `folder-${id}` },
    });
    return {
      account,
      notes: () => client.open("notes"),
      folder: (id: string) => client.open("folder", id),
    };
  }
  return {
    loadPage,
    listFiles: stored.list,
    refuseRemoves: () => void (isRemoveRefused = true),
    allowRemoves: () => void (isRemoveRefused = false),
    beforeNewFile: (run: typeof beforeNewFile) => void (beforeNewFile = run),
  };
}

type Page = ReturnType<ReturnType<typeof createDevice>["loadPage"]>;

async function signUp({ account }: Page, email: string) {
  await account.signUp(email, await createAccountKey({ email, password }));
}

function userIdOf({ account }: Page): string {
  if (account.session.kind === "signed-out")
    throw new Error("Nobody is signed in");
  return account.session.user.id;
}

async function until(isDone: () => Promise<boolean>): Promise<void> {
  while (!(await isDone())) await Bun.sleep(5);
}

function readStored(userId: string, name: string): string {
  const chunks = db.all<{ bytes: Uint8Array }>(
    `SELECT bytes FROM database_chunks JOIN databases ON databases.id = database_id
     WHERE user_id = ? AND name = ? ORDER BY position`,
    userId,
    name,
  );
  const decoder = new TextDecoder("latin1");
  return chunks.map(({ bytes }) => decoder.decode(bytes)).join("");
}

/** As someone with the server's disk could. */
function copyStored(userId: string, fromName: string, toName: string): void {
  db.run(
    `INSERT INTO databases (user_id, name, size_bytes, modified_at_ms)
     SELECT user_id, ?, size_bytes, modified_at_ms FROM databases
     WHERE user_id = ? AND name = ?`,
    toName,
    userId,
    fromName,
  );
  db.run(
    `INSERT INTO database_chunks (database_id, position, bytes)
     SELECT copy.id, position, bytes
     FROM database_chunks
     JOIN databases AS original ON original.id = database_id
     JOIN databases AS copy ON copy.user_id = original.user_id AND copy.name = ?
     WHERE original.user_id = ? AND original.name = ?`,
    toName,
    userId,
    fromName,
  );
}

test.concurrent(
  "what a device made signed out moves into the account, and reaches the user's other device",
  async () => {
    const email = "join@example.com";
    const device = createDevice();
    const earlier = device.loadPage();
    await earlier.notes().mutate.add("in-notes", "met Grace");
    await earlier.folder("a").mutate.add("in-folder", "met Grace");

    // This page never opens the databases, so it finds them by their files.
    const page = device.loadPage();
    await signUp(page, email);
    expect(page.account.session).toMatchObject({
      kind: "signed-in",
      user: { email },
    });
    expect(await page.folder("a").query.text("in-folder")).toBe("met Grace");

    const other = createDevice().loadPage();
    await other.account.signIn({ email, password });
    await Promise.all([other.notes().sync(), other.folder("a").sync()]);
    expect(await other.notes().query.text("in-notes")).toBe("met Grace");
    expect(await other.folder("a").query.text("in-folder")).toBe("met Grace");
  },
);

test.concurrent(
  "reaches a Starling that its server mounts elsewhere",
  async () => {
    for (const basePath of ["/my/backend", ""] as const) {
      const movedDir = mkdtempSync(path.join(tmpdir(), "starling-moved-"));
      const moved = createStarling({
        dataDir: movedDir,
        adminPassword: "correct horse battery",
        basePath,
      });
      const movedServer = Bun.serve({ port: 0, fetch: moved.handle });
      try {
        const url = movedServer.url.href;
        const page = createDevice({ url, basePath }).loadPage();
        await page.notes().mutate.add("note", "met Grace");
        await signUp(page, "moved@example.com");
        await page.notes().sync();

        const movedDb = openDatabase(path.join(movedDir, "sync.sqlite"));
        const databases = listDatabases(movedDb, userIdOf(page));
        movedDb.close();
        expect(databases.map((database) => database.name)).toEqual(["notes"]);
      } finally {
        await movedServer.stop(true);
        moved.close();
        rmSync(movedDir, { recursive: true });
      }
    }
  },
);

test.concurrent(
  "Starling holds private fields only as ciphertext, written signed out or in",
  async () => {
    const page = createDevice().loadPage();
    await page.notes().mutate.add("signed-out", "met Grace");
    await signUp(page, "private@example.com");
    await page.notes().mutate.add("signed-in", "met Ada");
    await page.notes().sync();

    const stored = readStored(userIdOf(page), "notes");
    expect(stored).toContain("signed-out");
    expect(stored).toContain("signed-in");
    expect(stored).not.toMatch(/Grace|Ada/);
  },
);

test.concurrent(
  "Starling can't pass off one database's private fields as another's",
  async () => {
    const email = "swapped@example.com";
    const page = createDevice().loadPage();
    await signUp(page, email);
    await page.folder("a").mutate.add("note", "met Grace");
    await page.folder("a").sync();
    copyStored(userIdOf(page), "folder-a", "folder-b");

    const other = createDevice().loadPage();
    await other.account.signIn({ email, password });
    await Promise.all([other.folder("a").sync(), other.folder("b").sync()]);
    expect(await other.folder("a").query.text("note")).toBe("met Grace");
    await expect(other.folder("b").query.text("note")).rejects.toThrow();
  },
);

test.concurrent(
  "signing in leaves what the account has, or has deleted, as it is",
  async () => {
    const email = "keep@example.com";
    const first = createDevice().loadPage();
    await signUp(first, email);
    await first.notes().mutate.add("same", "from the account");
    await first.notes().mutate.add("deleted");
    await first.notes().mutate.remove("deleted");
    await first.notes().sync();

    const second = createDevice().loadPage();
    await second.notes().mutate.add("same", "made signed out");
    await second.notes().mutate.add("deleted");
    await second.notes().mutate.add("new");
    await second.account.signIn({ email, password });
    expect((await second.notes().query.ids()).sort()).toEqual(["new", "same"]);
    expect(await second.notes().query.text("same")).toBe("from the account");
  },
);

test.concurrent(
  "a reload stays signed in, with no word from the server",
  async () => {
    const device = createDevice();
    const page = device.loadPage();
    await signUp(page, "reload@example.com");

    const reloaded = device.loadPage();
    expect(reloaded.account.session).toEqual(page.account.session);
  },
);

test.concurrent(
  "signing out ends the token and deletes the device's copy, and leaves the synced one",
  async () => {
    const email = "sign-out@example.com";
    const device = createDevice();
    const page = device.loadPage();
    await signUp(page, email);
    const { session } = page.account;
    if (session.kind !== "signed-in")
      throw new Error("Expected to be signed in");
    const askWhose = () =>
      fetch(new URL("/starling/auth/user", server.url), {
        headers: { authorization: `Bearer ${session.token}` },
      });
    expect((await askWhose()).status).toBe(200);
    await page.notes().mutate.add("synced");
    await page.folder("a").mutate.add("synced");
    const reloaded = device.loadPage();
    expect(await reloaded.account.hasUnsyncedChanges()).toBe(false);

    await page.account.signOut();
    expect((await askWhose()).status).toBe(401);
    expect(page.account.session).toEqual({ kind: "signed-out" });
    expect(await device.listFiles()).toEqual([]);
    expect(await page.notes().query.ids()).toEqual([]);
    expect(device.loadPage().account.session).toEqual({ kind: "signed-out" });

    await page.account.signIn({ email, password });
    await page.folder("a").sync();
    expect(await page.folder("a").query.ids()).toEqual(["synced"]);
  },
);

test.concurrent(
  "a file that signing out couldn't delete goes when the app next loads",
  async () => {
    const device = createDevice();
    const page = device.loadPage();
    await signUp(page, "left@example.com");
    await page.notes().mutate.add("note");
    const files = await device.listFiles();

    device.refuseRemoves();
    await page.account.signOut();
    expect(await device.listFiles()).toEqual(files);

    device.allowRemoves();
    device.loadPage();
    await until(async () => (await device.listFiles()).length === 0);
  },
);

test.concurrent(
  "a tab that loads during a sign-in leaves the files being filled",
  async () => {
    const device = createDevice();
    const page = device.loadPage();
    await page.notes().mutate.add("note");
    await page.folder("a").mutate.add("in-folder");
    const paused = Promise.withResolvers<void>();
    const resumed = Promise.withResolvers<void>();
    device.beforeNewFile(async (name) => {
      if (!name.includes("folder-a")) return;
      paused.resolve();
      await resumed.promise;
    });

    const signingUp = signUp(page, "second-tab@example.com");
    await paused.promise;
    // Time for `notes` to be filled.
    await Bun.sleep(200);
    const files = await device.listFiles();
    expect(files).toHaveLength(3);
    device.loadPage();
    await Bun.sleep(50); // Time for that page to look for old files.
    expect(await device.listFiles()).toEqual(files);

    resumed.resolve();
    await signingUp;
    expect(await page.notes().query.ids()).toEqual(["note"]);
  },
);

test.concurrent(
  "if what was made signed out can't be moved, the user stays signed out and keeps it",
  async () => {
    const email = "refused@example.com";
    await signUp(createDevice().loadPage(), email);
    const device = createDevice();
    const page = device.loadPage();
    await page.notes().mutate.add("note");
    await page.folder("a").mutate.add("in-folder");
    const files = await device.listFiles();

    let isFull = true;
    device.beforeNewFile(async (name) => {
      // `notes` is still moved, and has to go.
      if (isFull && name.includes("folder-a"))
        throw new Error("the disk is full");
    });
    await expect(page.account.signIn({ email, password })).rejects.toThrow(
      "the disk is full",
    );
    expect(page.account.session).toEqual({ kind: "signed-out" });
    expect(await page.notes().query.ids()).toEqual(["note"]);
    expect(await device.listFiles()).toEqual(files);

    isFull = false;
    await page.account.signIn({ email, password });
    expect(await page.notes().query.ids()).toEqual(["note"]);
    expect(await page.folder("a").query.ids()).toEqual(["in-folder"]);
  },
);

test.concurrent(
  "a login changed elsewhere ends the session, which keeps its data until they sign in again",
  async () => {
    const email = "change@example.com";
    const next = {
      email: "changed@example.com",
      password: "another long password",
    };
    const device = createDevice();
    const page = device.loadPage();
    await signUp(page, email);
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
    expect(page.account.session.kind).toBe("signed-in");
    await elsewhere.notes().sync();
    expect(await elsewhere.notes().query.ids()).toEqual(["unsynced"]);
  },
);

test.concurrent(
  "a login change that's refused leaves no token behind",
  async () => {
    await signUp(createDevice().loadPage(), "held@example.com");
    const page = createDevice().loadPage();
    await signUp(page, "keeps-login@example.com");

    await expect(
      page.account.changeLogin({
        currentPassword: password,
        email: "held@example.com",
      }),
    ).rejects.toMatchObject({ code: "EMAIL_TAKEN" });
    const tokens = db.all(
      "SELECT token_hash FROM tokens WHERE user_id = ?",
      userIdOf(page),
    );
    expect(tokens).toHaveLength(1);
    await page.notes().sync();
  },
);

test.concurrent(
  "nobody else can sign in over data that's still on the device",
  async () => {
    await signUp(createDevice().loadPage(), "grace@example.com");
    const page = createDevice().loadPage();
    await signUp(page, "ada@example.com");
    await page.notes().mutate.add("ada's");
    const { session } = page.account;

    await expect(
      page.account.signIn({ email: "grace@example.com", password }),
    ).rejects.toThrow(OtherAccountError);
    await expect(signUp(page, "new@example.com")).rejects.toThrow(
      OtherAccountError,
    );
    expect(page.account.session).toEqual(session);
    expect(await page.notes().query.ids()).toEqual(["ada's"]);
  },
);

test.concurrent(
  "deleting the account needs the password, and deletes the device's copy",
  async () => {
    const email = "delete@example.com";
    const page = createDevice().loadPage();
    await signUp(page, email);
    await page.notes().mutate.add("note");

    await expect(
      page.account.deleteAccount("the wrong password"),
    ).rejects.toThrow("Wrong email or password");
    expect(await page.notes().query.ids()).toEqual(["note"]);

    await page.account.deleteAccount(password);
    expect(page.account.session).toEqual({ kind: "signed-out" });
    expect(await page.notes().query.ids()).toEqual([]);
    await expect(page.account.signIn({ email, password })).rejects.toThrow(
      "Wrong email or password",
    );
  },
);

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
    const { account, notes } = device.loadPage();
    await notes().mutate.add("note");
    await expect(notes().sync()).rejects.toThrow();
    await expect(account.deleteAccount(password)).rejects.toMatchObject({
      code: "UNREACHABLE",
    });
    expect(account.session.kind).toBe("signed-in");

    await account.signOut();
    expect(await device.listFiles()).toEqual([]);
    expect(device.loadPage().account.session.kind).toBe("signed-out");
  } finally {
    globalThis.fetch = realFetch;
  }
});
