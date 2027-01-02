import { openMemory, sync, type SyncReply } from "@byearlybird/starling-db";
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AllowedOrigins } from "./cors";
import { createStarling } from "../index";
import { openDatabase } from "./database";
import {
  DEFAULT_BASE_PATH,
  type Reset,
  type Session,
  type User,
  type UserDetails,
} from "@starling/contract";
import { listDatabases } from "./user-databases";
import {
  createReset,
  createUser,
  findUserByToken,
  issueToken,
  TOKEN_DURATION_MS,
} from "./user-store";

// The tests share one server, and so its rate limits: of the 20 a minute that sign-in, changing
// credentials and deleting an account share, they use 15, and of the admin's 10 sign-ins, 7.

const adminPassword = "correct horse battery";
const dataDir = mkdtempSync(path.join(tmpdir(), "starling-api-"));
const server = startServer();
/** The server's own accounts, to make users, tokens and resets without a request. */
const db = openDatabase(path.join(dataDir, "sync.sqlite"));
afterAll(async () => {
  await server.stop();
  db.close();
  rmSync(dataDir, { recursive: true });
});

/** Each server counts rate limits afresh. */
function startServer(allowedOrigins: AllowedOrigins = "*") {
  const starling = createStarling({
    dataDir,
    adminPassword,
    secureCookie: true,
    trustProxy: null,
    allowedOrigins,
  });
  const server = Bun.serve({
    port: 0,
    fetch: starling.handle,
  });
  return {
    starling,
    url: server.url,
    stop: async () => {
      await server.stop(true);
      starling.close();
    },
  };
}

/** `path` is within Starling, as `/auth/sign-in`. */
function call(
  method: string,
  path: string,
  options: {
    body?: unknown;
    headers?: Record<string, string>;
    baseUrl?: URL;
  } = {},
) {
  const url = new URL(DEFAULT_BASE_PATH + path, options.baseUrl ?? server.url);
  return fetch(url, {
    method,
    headers: { "content-type": "application/json", ...options.headers },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
}

async function signInAsAdmin(): Promise<Record<string, string>> {
  const response = await call("POST", "/admin/api/session", {
    body: { password: adminPassword },
  });
  return { cookie: response.headers.get("set-cookie")?.split(";")[0] ?? "" };
}

function bearer(token: string) {
  return { authorization: `Bearer ${token}` };
}

async function isTokenGood(token: string): Promise<boolean> {
  const response = await call("GET", "/auth/user", { headers: bearer(token) });
  return response.status === 200;
}

async function signInStatus(credentials: { email: string; authKey: string }) {
  return (await call("POST", "/auth/sign-in", { body: credentials })).status;
}

function readReset(secret: string) {
  return call("POST", "/auth/reset/read", { body: { secret } });
}

/** The server only stores and compares these, so any of the right length will do. */
function keysFor(email: string) {
  return {
    email,
    authKey: "a".repeat(43),
    wrappedKey: "w".repeat(80),
    recoveryWrappedKey: "r".repeat(80),
  };
}

test("a user signs up, signs in elsewhere, and signs out of one session", async () => {
  const signUp = await call("POST", "/auth/sign-up", {
    body: keysFor("Ada@Example.com"),
  });
  expect(signUp.status).toBe(201);
  const first = (await signUp.json()) as Session;
  expect(first.user.email).toBe("ada@example.com");

  const signIn = await call("POST", "/auth/sign-in", {
    body: keysFor("ada@example.com"),
  });
  const second = (await signIn.json()) as Session;
  expect(second.wrappedKey).toBe(keysFor("").wrappedKey);

  expect(
    (
      await call("POST", "/auth/sign-out", {
        headers: bearer(first.token),
      })
    ).status,
  ).toBe(204);
  expect(await isTokenGood(first.token)).toBe(false);

  const me = await call("GET", "/auth/user", {
    headers: bearer(second.token),
  });
  expect(await me.json()).toEqual({ user: first.user });
});

test("sign-up rejects a taken email and invalid credentials", async () => {
  await createUser(db, keysFor("taken@example.com"), 0);
  const statusFor = async (body: unknown) =>
    (await call("POST", "/auth/sign-up", { body })).status;

  expect(await statusFor(keysFor("TAKEN@example.com"))).toBe(409);
  expect(await statusFor(keysFor("nope"))).toBe(400);
  const { recoveryWrappedKey, ...unrecoverable } = keysFor("new@example.com");
  expect(await statusFor(unrecoverable)).toBe(400);
});

test("a wrong password and an unknown email look the same", async () => {
  await createUser(db, keysFor("known@example.com"), 0);
  const wrongPassword = await call("POST", "/auth/sign-in", {
    body: { email: "known@example.com", authKey: "b".repeat(43) },
  });
  const unknownEmail = await call("POST", "/auth/sign-in", {
    body: keysFor("unknown@example.com"),
  });
  expect(wrongPassword.status).toBe(401);
  expect(unknownEmail.status).toBe(401);
  expect(await wrongPassword.json()).toEqual(await unknownEmail.json());
});

test("a token in use outlives its first expiry, but an expired one stays expired", async () => {
  const user = await createUser(db, keysFor("renew@example.com"), 0);
  if (!user) throw new Error("expected a new user");
  const nowMs = Date.now();
  const inUse = issueToken(db, user.id, nowMs - TOKEN_DURATION_MS + 60_000);
  const expired = issueToken(db, user.id, nowMs - TOKEN_DURATION_MS);

  expect(await isTokenGood(inUse.token)).toBe(true);
  expect(findUserByToken(db, inUse.token, inUse.expiresAtMs)).toEqual(user);

  expect(await isTokenGood(expired.token)).toBe(false);
  expect(await isTokenGood(expired.token)).toBe(false);
});

test("the auth and sync APIs can be called from any origin, or only from those listed", async () => {
  const allowed = "https://app.example.com";
  const elsewhere = "https://elsewhere.example";
  const restricted = startServer([allowed, "http://localhost:3001"]);
  try {
    for (const [method, path] of [
      ["OPTIONS", "/auth/sign-in"],
      ["GET", "/auth/user"],
      ["OPTIONS", "/sync/notes"],
      ["POST", "/sync/notes"],
    ] as const) {
      const headersFor = async (origin: string, baseUrl: URL) =>
        (await call(method, path, { headers: { origin }, baseUrl })).headers;

      const open = await headersFor(elsewhere, server.url);
      expect(open.get("access-control-allow-origin")).toBe("*");
      if (method === "OPTIONS") {
        expect(open.get("access-control-allow-headers")).toContain(
          "Authorization",
        );
      }

      const listed = await headersFor(allowed, restricted.url);
      expect(listed.get("access-control-allow-origin")).toBe(allowed);
      expect(listed.get("vary")).toContain("Origin");
      const unlisted = await headersFor(elsewhere, restricted.url);
      expect(unlisted.get("access-control-allow-origin")).toBeNull();
      expect(unlisted.get("vary")).toContain("Origin");
    }
  } finally {
    await restricted.stop();
  }
});

test("the API and the dashboard answer under the base path, and nowhere else, signed out too", async () => {
  for (const basePath of ["/my/backend", ""] as const) {
    const starling = createStarling({
      dataDir,
      adminPassword,
      basePath,
      dashboardName: "Acme",
    });
    const moved = Bun.serve({ port: 0, fetch: starling.handle });
    try {
      const get = (path: string) => fetch(new URL(path, moved.url));

      const name = await get(`${basePath}/admin/api/dashboard-name`);
      expect(await name.json()).toEqual({ name: "Acme" });
      expect((await get("/starling/admin/api/dashboard-name")).status).toBe(
        404,
      );

      const page = await get(`${basePath}/admin/users/some-id`);
      expect(await page.text()).toContain(`<base href="${basePath}/admin/" />`);
      const resetPage = await get(`${basePath}/auth/reset`);
      expect(resetPage.headers.get("content-type")).toStartWith("text/html");
    } finally {
      await moved.stop(true);
      starling.close();
    }
  }
});

test("a malformed base path is refused", () => {
  for (const basePath of ["/", "/a b", '/"'] as const) {
    expect(() => createStarling({ dataDir, adminPassword, basePath })).toThrow(
      "must be like /starling",
    );
  }
});

test("the admin API can't be called from another origin", async () => {
  const headers = { origin: "https://elsewhere.example" };
  for (const method of ["OPTIONS", "GET"]) {
    const response = await call(method, "/admin/api/session", { headers });
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  }
});

test("a refusal says why, such as an app sending the password itself", async () => {
  const response = await call("POST", "/auth/sign-up", {
    body: { ...keysFor("new.app@example.com"), authKey: "a raw password" },
  });
  const refusal = (await response.json()) as { code: string; message: string };
  expect(refusal.code).toBe("BAD_REQUEST");
  expect(refusal.message).toContain("never the password itself");
});

test("a path that isn't the API's is not found", async () => {
  const response = await call("POST", "/nope", { body: {} });
  expect(response.status).toBe(404);
  expect(await response.json()).toMatchObject({ code: "NOT_FOUND" });
});

test("too many attempts are refused, invalid ones included, until a stated time", async () => {
  const limited = startServer();
  try {
    const attempt = () =>
      call("POST", "/auth/sign-in", {
        body: {},
        baseUrl: limited.url,
      });
    for (let i = 0; i < 20; i++) expect((await attempt()).status).toBe(400);

    const refused = await attempt();
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(refused.headers.get("access-control-allow-origin")).toBe("*");
  } finally {
    await limited.stop();
  }
});

async function createSignedInUser(email: string) {
  const user = await createUser(db, keysFor(email), 0);
  if (!user) throw new Error("expected a new user");
  return { user, token: issueToken(db, user.id, Date.now()).token };
}

/** A copy of a database, as an app on one of the user's devices holds it. */
async function openDevice(token: string, database: string) {
  const copy = await openMemory<{ notes: { text: string } }>();
  const path = `/sync/${database}`;
  return {
    add: (id: string, text: string) => copy.insert("notes", id, { text }),
    texts: () => copy.query("notes").map((note) => note.values.text),
    sync: () =>
      sync(copy, async (body) => {
        const response = await call("POST", path, {
          headers: bearer(token),
          body,
        });
        return response.json() as Promise<SyncReply>;
      }),
  };
}

function databaseNamesOf(userId: string): string[] {
  return listDatabases(db, userId).map((database) => database.name);
}

/** Starling makes a database when a device first syncs it. */
async function createDatabase(token: string, name: string) {
  const device = await openDevice(token, name);
  await device.sync();
}

test("a user's devices sync each database apart, and from other users", async () => {
  const ada = await createSignedInUser("ada.syncs@example.com");
  const grace = await createSignedInUser("grace.syncs@example.com");
  const phone = await openDevice(ada.token, "notes");
  const tablet = await openDevice(ada.token, "notes");
  const otherDatabase = await openDevice(ada.token, "work");
  const otherUser = await openDevice(grace.token, "notes");
  phone.add("n1", "from the phone");
  tablet.add("n2", "from the tablet");

  await phone.sync();
  await Promise.all([tablet.sync(), otherDatabase.sync(), otherUser.sync()]);
  await phone.sync();

  expect(phone.texts()).toEqual(["from the phone", "from the tablet"]);
  expect(tablet.texts()).toEqual(phone.texts());
  expect(otherDatabase.texts()).toEqual([]);
  expect(otherUser.texts()).toEqual([]);
});

test("a sync needs a token and a plain database name", async () => {
  const { token } = await createSignedInUser("names@example.com");
  const statusFor = async (name: string, headers = bearer(token)) =>
    (await call("POST", `/sync/${name}`, { headers, body: {} })).status;

  expect(await statusFor("notes", bearer("wrong"))).toBe(401);
  for (const name of ["..%2Fescape", "a.b", "Notes", "a".repeat(65)]) {
    expect(await statusFor(name)).toBe(400);
  }
});

test("a sync request that StarlingDB can't read is refused, with the reason, and makes no database", async () => {
  const { user, token } = await createSignedInUser("unreadable@example.com");
  const refusalOf = async (body: string) => {
    const url = new URL(`${DEFAULT_BASE_PATH}/sync/notes`, server.url);
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...bearer(token) },
      body,
    });
    expect(response.status).toBe(400);
    return ((await response.json()) as { message: string }).message;
  };

  expect(await refusalOf("not json")).toContain("Malformed");
  expect(await refusalOf('{"v":3,"ranges":"abc"}')).toContain("`ranges`");
  expect(await refusalOf('{"v":2}')).toContain("version 2");
  // A bad record is the request's fault too, and not damage in the server's file.
  const changes = [{ collection: "notes", id: "a", record: "nonsense" }];
  expect(await refusalOf(JSON.stringify({ v: 3, changes }))).toContain(
    "notes/a",
  );
  expect(listDatabases(db, user.id)).toEqual([]);
});

async function readUser(
  userId: string,
  headers: Record<string, string>,
): Promise<UserDetails> {
  const response = await call("GET", `/admin/api/users/${userId}`, {
    headers,
  });
  return (await response.json()) as UserDetails;
}

test("the admin sees a user's databases, and deletes them, the user and their tokens", async () => {
  const headers = await signInAsAdmin();
  const { user, token } = await createSignedInUser("databases@example.com");
  expect(await readUser(user.id, headers)).toEqual({
    user,
    databases: [],
    openDatabase: null,
  });

  await createDatabase(token, "work");
  await createDatabase(token, "notes");
  const { databases, openDatabase } = await readUser(user.id, headers);
  expect(databases.map((database) => database.name)).toEqual(["notes", "work"]);
  expect(databases[0]?.sizeBytes).toBeGreaterThan(0);
  expect(openDatabase?.name).toBe("notes");

  const listUsers = async () => {
    const list = await call("GET", "/admin/api/users", { headers });
    return ((await list.json()) as { users: User[] }).users;
  };
  expect(await listUsers()).toContainEqual(user);

  const userPath = `/admin/api/users/${user.id}`;
  expect((await call("DELETE", userPath, { headers })).status).toBe(204);
  expect(await listUsers()).not.toContainEqual(user);
  expect(await isTokenGood(token)).toBe(false);
  expect((await call("GET", userPath, { headers })).status).toBe(404);
  expect(databaseNamesOf(user.id)).toEqual([]);
});

test("the admin reads what a user's database holds, up to 100 records a collection", async () => {
  const headers = await signInAsAdmin();
  const { user, token } = await createSignedInUser("contents@example.com");
  const device = await openDevice(token, "notes");
  for (let i = 0; i < 101; i++) {
    device.add(`n${String(i).padStart(3, "0")}`, `note ${i}`);
  }
  await device.sync();
  await createDatabase(token, "a-first-one");

  const response = await call(
    "GET",
    `/admin/api/users/${user.id}?database=notes`,
    { headers },
  );
  const { openDatabase } = (await response.json()) as UserDetails;
  const collections = openDatabase?.collections ?? [];
  expect(collections).toHaveLength(1);
  expect(collections[0]).toMatchObject({ name: "notes", recordCount: 101 });
  expect(collections[0]?.records).toHaveLength(100);
  expect(collections[0]?.records[0]).toEqual({
    id: "n000",
    values: { text: "note 0" },
  });
});

test("reading a database that isn't the user's finds nothing, and creates nothing", async () => {
  const headers = await signInAsAdmin();
  const owner = await createSignedInUser("owner@example.com");
  const other = await createSignedInUser("other@example.com");
  await createDatabase(owner.token, "notes");
  await createDatabase(other.token, "work");

  const names = ["notes", `..%2F${owner.user.id}%2Fnotes`];
  for (const name of names) {
    const path = `/admin/api/users/${other.user.id}?database=${name}`;
    expect((await call("GET", path, { headers })).status).toBe(404);
  }
  expect(databaseNamesOf(other.user.id)).toEqual(["work"]);
});

test("an app's own route learns who sent a request", async () => {
  const { starling, url } = server;
  const { user, token } = await createSignedInUser("backend@example.com");

  const request = new Request(url, { headers: bearer(token) });
  expect(starling.authenticate(request)).toEqual(user);
  expect(starling.authenticate(new Request(url))).toBeNull();
  const forged = new Request(url, { headers: bearer("not-a-token") });
  expect(starling.authenticate(forged)).toBeNull();
});

test("an ID that isn't a user's finds nothing, and deletes nothing", async () => {
  const headers = await signInAsAdmin();
  const { user, token } = await createSignedInUser("bystander@example.com");
  await createDatabase(token, "notes");

  const escape = "/admin/api/users/..%2F";
  expect((await call("GET", escape, { headers })).status).toBe(404);
  expect((await call("DELETE", escape, { headers })).status).toBe(404);
  expect(databaseNamesOf(user.id)).toEqual(["notes"]);
});

test("managing users needs the admin, not a user token", async () => {
  const { user, token } = await createSignedInUser("plain@example.com");
  for (const [method, path] of [
    ["GET", "/admin/api/users"],
    ["GET", `/admin/api/users/${user.id}`],
    ["POST", `/admin/api/users/${user.id}/reset`],
    ["DELETE", `/admin/api/users/${user.id}`],
  ] as const) {
    const response = await call(method, path, { headers: bearer(token) });
    expect(response.status).toBe(401);
  }
});

test("only the right admin password sets a session cookie", async () => {
  const wrong = await call("POST", "/admin/api/session", {
    body: { password: "wrong" },
  });
  expect(wrong.status).toBe(401);
  expect(wrong.headers.get("set-cookie")).toBeNull();

  const right = await call("POST", "/admin/api/session", {
    body: { password: adminPassword },
  });
  const cookie = right.headers.get("set-cookie");
  expect(cookie).toContain("HttpOnly");
  expect(cookie).toContain("Secure");
  expect(cookie).toContain("SameSite=Strict");
  expect(cookie).toContain("Path=/;");

  const headers = { cookie: cookie?.split(";")[0] ?? "" };
  const isSignedIn = await call("GET", "/admin/api/session", {
    headers,
  });
  expect(await isSignedIn.json()).toEqual({ signedIn: true });
  const signOut = await call("DELETE", "/admin/api/session", {
    headers,
  });
  expect(signOut.headers.get("set-cookie")).toMatch(
    /^admin_session=;.*Max-Age=0/,
  );
});

const newKeys = {
  authKey: "n".repeat(43),
  wrappedKey: "x".repeat(80),
  recoveryWrappedKey: "y".repeat(80),
};

test("recovering keeps the user's data, and signs them out elsewhere", async () => {
  const headers = await signInAsAdmin();
  const email = "recovers@example.com";
  const { user, token } = await createSignedInUser(email);
  const device = await openDevice(token, "notes");
  device.add("n1", "still here");
  await device.sync();

  const created = await call("POST", `/admin/api/users/${user.id}/reset`, {
    headers,
  });
  const { secret } = ((await created.json()) as { reset: Reset }).reset;
  const { recoveryWrappedKey, ...keys } = newKeys;
  const recover = () =>
    call("POST", "/auth/reset/recover", { body: { secret, keys } });

  const statuses = (await Promise.all([recover(), recover()])).map(
    (response) => response.status,
  );
  expect(statuses.sort()).toEqual([204, 404]);

  expect(await isTokenGood(token)).toBe(false);
  expect(await signInStatus(keysFor(email))).toBe(401);
  const signIn = await call("POST", "/auth/sign-in", {
    body: { email, authKey: keys.authKey },
  });
  const session = (await signIn.json()) as Session;
  expect(session.wrappedKey).toBe(keys.wrappedKey);
  const newDevice = await openDevice(session.token, "notes");
  await newDevice.sync();
  expect(newDevice.texts()).toEqual(["still here"]);

  // The recovery code still works next time.
  const next = createReset(db, user.id, Date.now());
  expect(await (await readReset(next.secret)).json()).toEqual({
    email,
    recoveryWrappedKey: keysFor(email).recoveryWrappedKey,
  });
});

test("starting over deletes the user's data, and gives them a new ID", async () => {
  const email = "starts.over@example.com";
  const { user, token } = await createSignedInUser(email);
  await createDatabase(token, "notes");
  const { secret } = createReset(db, user.id, Date.now());

  await call("POST", "/auth/reset/start-over", {
    body: { secret, keys: newKeys },
  });

  expect(databaseNamesOf(user.id)).toEqual([]);
  expect(await isTokenGood(token)).toBe(false);
  const signIn = await call("POST", "/auth/sign-in", {
    body: { email, authKey: newKeys.authKey },
  });
  expect(((await signIn.json()) as Session).user.id).not.toBe(user.id);
});

test("changing an email and password keeps the user's data, and signs them out elsewhere", async () => {
  const email = "changes@example.com";
  const { user, token } = await createSignedInUser(email);
  const device = await openDevice(token, "notes");
  device.add("n1", "still here");
  await device.sync();
  const reset = createReset(db, user.id, Date.now());

  const next = {
    email: "changed@example.com",
    authKey: newKeys.authKey,
    wrappedKey: newKeys.wrappedKey,
  };
  const response = await call("POST", "/auth/change-credentials", {
    body: { current: keysFor(email), next },
  });
  expect(response.status).toBe(200);
  const session = (await response.json()) as Session;
  expect(session.user).toEqual({ ...user, email: next.email });

  expect(session.wrappedKey).toBe(next.wrappedKey);

  expect(await isTokenGood(token)).toBe(false);
  expect((await readReset(reset.secret)).status).toBe(404);
  expect(await signInStatus(keysFor(email))).toBe(401);
  expect(await signInStatus(next)).toBe(200);
  const newDevice = await openDevice(session.token, "notes");
  await newDevice.sync();
  expect(newDevice.texts()).toEqual(["still here"]);

  // The recovery code still works.
  const nextReset = createReset(db, user.id, Date.now());
  expect(await (await readReset(nextReset.secret)).json()).toEqual({
    email: next.email,
    recoveryWrappedKey: keysFor(email).recoveryWrappedKey,
  });
});

test("a taken email or wrong password changes nothing", async () => {
  await createUser(db, keysFor("occupied@example.com"), 0);
  const email = "unchanged@example.com";
  const { token } = await createSignedInUser(email);
  const { authKey, wrappedKey } = newKeys;
  const statusFor = async (currentAuthKey: string, nextEmail: string) => {
    const response = await call("POST", "/auth/change-credentials", {
      body: {
        current: { email, authKey: currentAuthKey },
        next: { email: nextEmail, authKey, wrappedKey },
      },
    });
    return response.status;
  };

  expect(await statusFor(keysFor(email).authKey, "Occupied@example.com")).toBe(
    409,
  );
  expect(await statusFor("b".repeat(43), "free@example.com")).toBe(401);
  expect(await isTokenGood(token)).toBe(true);
  expect(await signInStatus(keysFor(email))).toBe(200);
});

test("a user deletes their account and data, but only with their password", async () => {
  const email = "leaves@example.com";
  const { user, token } = await createSignedInUser(email);
  await createDatabase(token, "notes");
  const deleteAccount = async (authKey: string) =>
    (
      await call("POST", "/auth/delete-account", {
        body: { email, authKey },
      })
    ).status;

  expect(await deleteAccount("b".repeat(43))).toBe(401);
  expect(databaseNamesOf(user.id)).toEqual(["notes"]);
  expect(await isTokenGood(token)).toBe(true);

  expect(await deleteAccount(keysFor(email).authKey)).toBe(204);
  expect(databaseNamesOf(user.id)).toEqual([]);
  expect(await isTokenGood(token)).toBe(false);
  expect(await signInStatus(keysFor(email))).toBe(401);
});
