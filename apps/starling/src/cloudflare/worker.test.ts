import {
  evictDurableObject,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import type { SyncRequest } from "@byearlybird/starling-db";
import type { Session } from "@starling/contract";
import { expect, test, vi } from "vite-plus/test";
import { host } from "#test-host";
import { TEST_ENV } from "../test-env";
import { findAccounts } from "./find-accounts";
import { SyncedDatabase } from "./synced-database";
import { findSyncedDatabase } from "./user-databases";

const { fetchStarling, readStored } = host;

function post(path: string, body: unknown, token = "") {
  return fetchStarling(`http://localhost${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
}

const authKey = "a".repeat(43);

async function signUp(email: string): Promise<Session> {
  const response = await post("/api/auth/sign-up", {
    email,
    authKey,
    wrappedKey: "w".repeat(80),
    recoveryWrappedKey: "r".repeat(80),
  });
  return response.json<Session>();
}

function createSyncRequest(text: string): SyncRequest {
  const record = `1.c9c5968f1c72\ntext "${text}"`;
  return { v: 3, changes: [{ collection: "notes", id: text, record }] };
}

test("users, and the admin's session, outlast a restart", async () => {
  const { user } = await signUp("ada@example.com");
  const signIn = await post("/api/admin/session", {
    password: TEST_ENV.ADMIN_PASSWORD,
  });
  const cookie = signIn.headers.get("set-cookie")?.split(";")[0] ?? "";

  await evictDurableObject(findAccounts());

  const users = await fetchStarling("http://localhost/api/admin/users", {
    headers: { cookie },
  });
  expect(await users.json()).toEqual({ users: [user] });
});

test("data that couldn't be deleted with its user is tried again", async () => {
  const email = "retried@example.com";
  const { user, token } = await signUp(email);
  await post("/api/databases/notes/sync", createSyncRequest("kept"), token);
  expect(await readStored(user.id, "notes")).toContain("kept");
  const failure = vi
    .spyOn(SyncedDatabase.prototype, "delete")
    .mockRejectedValueOnce(new Error("unreachable"));
  vi.spyOn(console, "error").mockImplementationOnce(() => {});

  await post("/api/auth/delete-account", { email, authKey });
  await vi.waitFor(async () => {
    await runDurableObjectAlarm(findAccounts());
    expect(await readStored(user.id, "notes")).toBe("");
  });
  expect(failure).toHaveBeenCalledTimes(2);
});

test("a sync that fails partway changes nothing", async () => {
  const database = findSyncedDatabase("user", "notes");
  await database.answerSync(createSyncRequest("from before"));
  const before = await readStored("user", "notes");
  expect(before).toContain("from before");

  await runInDurableObject(database, (instance, { storage }) => {
    vi.spyOn(storage.kv, "put").mockImplementationOnce(() => {
      throw new Error("the disk is full");
    });
    expect(() => instance.answerSync(createSyncRequest("half"))).toThrow(
      "the disk is full",
    );
  });
  expect(await readStored("user", "notes")).toBe(before);
});
