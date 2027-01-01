import { openMemory, sync, type SyncReply } from "@byearlybird/starling-db";
import type { Session, UserDetails } from "@starling/contract";
import { afterAll, expect, test } from "bun:test";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { SyncResult } from "../api/store";

// The store in Cloudflare's own runtime. What the API does on any store is in `api.test.ts`.

const adminPassword = "correct horse battery";
const dataDir = mkdtempSync(path.join(tmpdir(), "starling-cloudflare-"));
const script = await bundleWorker();
let worker = startWorker();
afterAll(async () => {
  await worker.dispose();
  rmSync(dataDir, { recursive: true });
});

async function bundleWorker(): Promise<string> {
  const { outputs } = await Bun.build({
    entrypoints: [path.join(import.meta.dir, "test-worker.ts")],
    target: "browser",
    external: ["cloudflare:*", "node:*", "*.wasm"],
  });
  return outputs[0]!.text();
}

function startWorker(): Miniflare {
  const wasm = "@byearlybird/starling-db/starling-db_bg.wasm";
  const options = convertV4MiniflareOptions({
    modules: [
      { type: "ESModule", path: "worker.js", contents: script },
      {
        type: "CompiledWasm",
        path: wasm,
        contents: readFileSync(Bun.fileURLToPath(import.meta.resolve(wasm))),
      },
    ],
    compatibilityDate: "2026-12-17",
    compatibilityFlags: ["nodejs_compat"],
    bindings: { ADMIN_PASSWORD: adminPassword },
    durableObjects: {
      ACCOUNTS: { className: "StarlingAccounts", useSQLite: true },
      DATABASES: { className: "StarlingDatabase", useSQLite: true },
    },
  });
  return new Miniflare({ ...options, resourcePersistencePath: dataDir });
}

async function call(
  method: string,
  pathname: string,
  { headers, body }: { headers?: Record<string, string>; body?: unknown } = {},
): Promise<Response> {
  return fetch(new URL(pathname, await worker.ready), {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const keys = {
  authKey: "a".repeat(43),
  wrappedKey: "w".repeat(80),
  recoveryWrappedKey: "r".repeat(80),
};
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

async function signUp(email: string): Promise<Session> {
  const body = { email, ...keys };
  const response = await call("POST", "/api/auth/sign-up", { body });
  expect(response.status).toBe(201);
  return (await response.json()) as Session;
}

async function signInAsAdmin(): Promise<Record<string, string>> {
  const body = { password: adminPassword };
  const response = await call("POST", "/api/admin/session", { body });
  return { cookie: response.headers.get("set-cookie")!.split(";")[0]! };
}

async function openDevice(token: string) {
  const copy = await openMemory<{ notes: { text: string } }>();
  return {
    copy,
    sync: () =>
      sync(copy, async (body) => {
        const headers = bearer(token);
        const path = "/api/databases/notes/sync";
        const response = await call("POST", path, { headers, body });
        return (await response.json()) as SyncReply;
      }),
  };
}

test("accounts and databases outlast a restart, and the admin sees them", async () => {
  const { user, token } = await signUp("ada@example.com");
  const phone = await openDevice(token);
  // Too much for one of the chunks that a file is kept in.
  for (let i = 0; i < 100; i++) {
    phone.copy.insert("notes", `n${i}`, { text: "a note ".repeat(50) });
  }
  await phone.sync();

  await worker.dispose();
  worker = startWorker();

  const laptop = await openDevice(token);
  await laptop.sync();
  expect(laptop.copy.query("notes")).toEqual(phone.copy.query("notes"));

  const headers = await signInAsAdmin();
  const details = await call("GET", `/api/admin/users/${user.id}`, { headers });
  const { databases, openDatabase } = (await details.json()) as UserDetails;
  expect(databases).toHaveLength(1);
  expect(databases[0]?.sizeBytes).toBeGreaterThan(0);
  expect(openDatabase).toMatchObject({
    name: "notes",
    collections: [{ name: "notes", recordCount: 100 }],
  });
});

test("the Worker's own route learns who sent a request, and reads their database", async () => {
  const { user, token } = await signUp("backend@example.com");
  const device = await openDevice(token);
  device.copy.insert("notes", "n1", { text: "a note" });
  await device.sync();

  const mine = await call("GET", "/my-notes", { headers: bearer(token) });
  expect(await mine.json()).toMatchObject({
    user,
    collections: [
      { name: "notes", records: [{ id: "n1", values: { text: "a note" } }] },
    ],
  });
  expect((await call("GET", "/my-notes")).status).toBe(401);
});

test("a taken email is refused, and a changed login replaces the old one", async () => {
  await signUp("taken@example.com");
  await signUp("old@example.com");
  const changeTo = async (email: string) => {
    const current = { email: "old@example.com", authKey: keys.authKey };
    const next = { email, authKey: "b".repeat(43), wrappedKey: "x".repeat(80) };
    const body = { current, next };
    return (await call("POST", "/api/auth/change-credentials", { body }))
      .status;
  };

  expect(await changeTo("taken@example.com")).toBe(409);
  expect(await changeTo("new@example.com")).toBe(200);
  expect(await changeTo("newer@example.com")).toBe(401);
});

test("deleting a user ends their sessions and deletes their data, whatever is still syncing", async () => {
  const { user, token } = await signUp("gone@example.com");
  const device = await openDevice(token);
  device.copy.insert("notes", "n1", { text: "a note" });
  await device.sync();

  const body = { email: user.email, authKey: keys.authKey };
  const deletion = await call("POST", "/api/auth/delete-account", { body });
  expect(deletion.status).toBe(204);
  const headers = bearer(token);
  expect((await call("GET", "/api/auth/user", { headers })).status).toBe(401);

  // The databases go just after, by an alarm.
  const lateSync = async () => {
    const response = await call("POST", `/late-sync?user=${user.id}`);
    return (await response.json()) as SyncResult;
  };
  while ((await lateSync()).kind !== "deleted") await Bun.sleep(20);
});
