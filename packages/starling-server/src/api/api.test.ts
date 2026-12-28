import { sync, type SyncReply } from "@byearlybird/starling-db";
import { Db, memoryFile } from "@byearlybird/starling-db/node";
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AllowedOrigins } from "./cors";
import {
  createSessionToken,
  deriveSessionKey,
  isSessionTokenValid,
  SESSION_DURATION_MS,
} from "./admin-session";
import { createApiRoutes } from "./api";
import type { Reset, Session, User, UserDetails } from "@starling/contract";
import {
  createReset,
  createUser,
  findUserByReset,
  findUserByToken,
  issueToken,
  openDatabase,
  RESET_DURATION_MS,
  startSession,
  TOKEN_DURATION_MS,
} from "./user-store";

const adminPassword = "correct horse battery";
const dashboardName = "Acme";
const db = openDatabase(":memory:");
const usersDir = mkdtempSync(path.join(tmpdir(), "sync-files-"));
const server = startServer();
afterAll(() => {
  server.stop(true);
  rmSync(usersDir, { recursive: true });
});

/** Each server counts rate limits afresh. */
function startServer(allowedOrigins: AllowedOrigins = "*") {
  return Bun.serve({
    port: 0,
    routes: createApiRoutes({
      db,
      usersDir,
      adminPassword,
      secureCookie: true,
      trustProxy: null,
      allowedOrigins,
      dashboardName,
    }),
  });
}

function call(
  method: string,
  path: string,
  options: {
    body?: unknown;
    headers?: Record<string, string>;
    baseUrl?: URL;
  } = {},
) {
  return fetch(new URL(path, options.baseUrl ?? server.url), {
    method,
    headers: { "content-type": "application/json", ...options.headers },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
}

async function signInAsAdmin(): Promise<Record<string, string>> {
  const response = await call("POST", "/api/admin/session", {
    body: { password: adminPassword },
  });
  return { cookie: response.headers.get("set-cookie")?.split(";")[0] ?? "" };
}

function bearer(token: string) {
  return { authorization: `Bearer ${token}` };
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
  const signUp = await call("POST", "/api/auth/sign-up", {
    body: keysFor("Ada@Example.com"),
  });
  expect(signUp.status).toBe(201);
  const first = (await signUp.json()) as Session;
  expect(first.user.email).toBe("ada@example.com");

  const signIn = await call("POST", "/api/auth/sign-in", {
    body: keysFor("ada@example.com"),
  });
  const second = (await signIn.json()) as Session;
  expect(second.wrappedKey).toBe(keysFor("").wrappedKey);

  expect(
    (await call("POST", "/api/auth/sign-out", { headers: bearer(first.token) }))
      .status,
  ).toBe(204);
  expect(
    (await call("GET", "/api/auth/user", { headers: bearer(first.token) }))
      .status,
  ).toBe(401);

  const me = await call("GET", "/api/auth/user", {
    headers: bearer(second.token),
  });
  expect(await me.json()).toEqual({ user: first.user });
});

test("sign-up rejects a taken email and invalid credentials", async () => {
  await createUser(
    db,
    keysFor("taken@example.com"),
    0,
  );
  const statusFor = async (body: unknown) =>
    (await call("POST", "/api/auth/sign-up", { body })).status;

  expect(
    await statusFor(keysFor("TAKEN@example.com")),
  ).toBe(409);
  expect(await statusFor(keysFor("nope"))).toBe(400);
  const { recoveryWrappedKey, ...unrecoverable } = keysFor("new@example.com");
  expect(await statusFor(unrecoverable)).toBe(400);
  expect(await statusFor(null)).toBe(400);
});

test("a wrong password and an unknown email look the same", async () => {
  await createUser(
    db,
    keysFor("known@example.com"),
    0,
  );
  const wrongPassword = await call("POST", "/api/auth/sign-in", {
    body: { email: "known@example.com", authKey: "b".repeat(43) },
  });
  const unknownEmail = await call("POST", "/api/auth/sign-in", {
    body: keysFor("unknown@example.com"),
  });
  expect(wrongPassword.status).toBe(401);
  expect(unknownEmail.status).toBe(401);
  expect(await wrongPassword.json()).toEqual(await unknownEmail.json());
});

test("a user token expires", async () => {
  const user = await createUser(
    db,
    keysFor("expiring@example.com"),
    0,
  );
  if (!user) throw new Error("expected a new user");
  const { token } = issueToken(db, user.id, 0);
  expect(findUserByToken(db, token, TOKEN_DURATION_MS - 1)).toEqual(user);
  expect(findUserByToken(db, token, TOKEN_DURATION_MS)).toBeNull();
});

test("a token in use outlives its first expiry, but an expired one stays expired", async () => {
  const user = await createUser(db, keysFor("renew@example.com"), 0);
  const nowMs = Date.now();
  const almostExpired = nowMs - TOKEN_DURATION_MS + 60_000;
  const { token, expiresAtMs } = issueToken(db, user!.id, almostExpired);
  const askWhose = () =>
    call("GET", "/api/auth/user", { headers: bearer(token) });

  expect((await askWhose()).status).toBe(200);
  expect(findUserByToken(db, token, expiresAtMs)).toEqual(user);

  db.query("UPDATE tokens SET expires_at_ms = ? WHERE user_id = ?").run(
    nowMs - 1,
    user!.id,
  );
  expect((await askWhose()).status).toBe(401);
  expect((await askWhose()).status).toBe(401);
});

test("the auth API can be called from another origin", async () => {
  const preflight = await call("OPTIONS", "/api/auth/sign-in");
  expect(preflight.headers.get("access-control-allow-origin")).toBe("*");
  expect(preflight.headers.get("access-control-allow-headers")).toContain(
    "Authorization",
  );
  const failure = await call("GET", "/api/auth/user");
  expect(failure.headers.get("access-control-allow-origin")).toBe("*");
});

test("the admin API can't be called from another origin", async () => {
  const headers = { origin: "https://elsewhere.example" };
  for (const method of ["OPTIONS", "GET"]) {
    const response = await call(method, "/api/admin/session", { headers });
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  }
});

test("a refusal says why, such as an app sending the password itself", async () => {
  const refusal = async (path: string, body: unknown) =>
    (await call("POST", path, { body })).json();

  expect(
    await refusal("/api/auth/sign-up", { email: "nope", authKey: "a raw password", wrappedKey: "", recoveryWrappedKey: "r".repeat(80) }),
  ).toMatchObject({
    code: "BAD_REQUEST",
    message:
      "Expected an email address; Expected an authKey from @starling/account-key, never the password itself; Expected a wrappedKey and a recoveryWrappedKey from @starling/account-key",
  });
  expect(await refusal("/api/nope", {})).toMatchObject({ code: "NOT_FOUND" });
});

test("too many attempts are refused, invalid ones included, until a stated time", async () => {
  const limited = startServer();
  try {
    const attempt = () =>
      call("POST", "/api/auth/sign-in", { body: {}, baseUrl: limited.url });
    for (let i = 0; i < 20; i++) expect((await attempt()).status).toBe(400);

    const refused = await attempt();
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(refused.headers.get("access-control-allow-origin")).toBe("*");
  } finally {
    limited.stop(true);
  }
});

test("the admin deletes a user, revoking their tokens", async () => {
  const headers = await signInAsAdmin();
  const { user, token } = await createSignedInUser("managed@example.com");
  expect(
    (await call("DELETE", `/api/admin/users/${user.id}`, { headers })).status,
  ).toBe(204);
  expect(
    (await call("GET", "/api/auth/user", { headers: bearer(token) })).status,
  ).toBe(401);

  const list = await call("GET", "/api/admin/users", { headers });
  const { users } = (await list.json()) as { users: User[] };
  expect(users).not.toContainEqual(user);
});

async function createSignedInUser(email: string) {
  const user = await createUser(db, keysFor(email), 0);
  if (!user) throw new Error("expected a new user");
  return { user, token: issueToken(db, user.id, Date.now()).token };
}

/** A copy of a database, as an app on one of the user's devices holds it. */
function createDevice(token: string, database: string) {
  const copy = new Db<{ notes: { text: string } }>(memoryFile());
  const path = `/api/databases/${database}/sync`;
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

test("a user's devices sync each database apart, and from other users", async () => {
  const ada = await createSignedInUser("ada.syncs@example.com");
  const grace = await createSignedInUser("grace.syncs@example.com");
  const phone = createDevice(ada.token, "notes");
  const tablet = createDevice(ada.token, "notes");
  const otherDatabase = createDevice(ada.token, "work");
  const otherUser = createDevice(grace.token, "notes");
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
    (await call("POST", `/api/databases/${name}/sync`, { headers, body: {} }))
      .status;

  expect(await statusFor("notes", bearer("wrong"))).toBe(401);
  for (const name of ["..%2Fescape", "a.b", "Notes", "a".repeat(65)]) {
    expect(await statusFor(name)).toBe(400);
  }
});

test("a sync request that StarlingDB can't read is refused, with the reason", async () => {
  const { token } = await createSignedInUser("unreadable@example.com");
  const refusalOf = async (body: string) => {
    const response = await fetch(
      new URL("/api/databases/notes/sync", server.url),
      {
        method: "POST",
        headers: { "content-type": "application/json", ...bearer(token) },
        body,
      },
    );
    expect(response.status).toBe(400);
    return ((await response.json()) as { message: string }).message;
  };

  expect(await refusalOf("not json")).toContain("Malformed");
  expect(await refusalOf('{"v":2,"ranges":"abc"}')).toContain("`ranges`");
  expect(await refusalOf('{"v":3}')).toContain("version 3");
  // A bad record is the request's fault too, and not damage in the server's file.
  const changes = [{ collection: "notes", id: "a", record: "nonsense" }];
  expect(await refusalOf(JSON.stringify({ v: 2, changes }))).toContain("notes/a");
});

test("a sync can be called from another origin, refusals included", async () => {
  const path = "/api/databases/notes/sync";
  const preflight = await call("OPTIONS", path);
  expect(preflight.headers.get("access-control-allow-origin")).toBe("*");
  expect(preflight.headers.get("access-control-allow-headers")).toContain(
    "Authorization",
  );
  const refusal = await call("POST", path, { body: {} });
  expect(refusal.headers.get("access-control-allow-origin")).toBe("*");
});

test("only allowed origins can call the auth and sync APIs, once they're listed", async () => {
  const allowed = "https://app.example.com";
  const restricted = startServer([allowed, "http://localhost:3001"]);
  try {
    for (const [method, path] of [
      ["OPTIONS", "/api/auth/sign-in"],
      ["GET", "/api/auth/user"],
      ["OPTIONS", "/api/databases/notes/sync"],
      ["POST", "/api/databases/notes/sync"],
    ] as const) {
      const allowedOriginFor = async (origin: string) => {
        const response = await call(method, path, {
          headers: { origin },
          baseUrl: restricted.url,
        });
        expect(response.headers.get("vary")).toContain("Origin");
        return response.headers.get("access-control-allow-origin");
      };
      expect(await allowedOriginFor(allowed)).toBe(allowed);
      expect(await allowedOriginFor("https://elsewhere.example")).toBeNull();
    }
  } finally {
    restricted.stop(true);
  }
});

async function readUser(
  userId: string,
  headers: Record<string, string>,
): Promise<UserDetails> {
  const response = await call("GET", `/api/admin/users/${userId}`, { headers });
  return (await response.json()) as UserDetails;
}

test("the admin sees a user's databases, which are deleted with the user", async () => {
  const headers = await signInAsAdmin();
  const { user, token } = await createSignedInUser("databases@example.com");
  expect(await readUser(user.id, headers)).toEqual({
    user,
    databases: [],
    openDatabase: null,
  });

  await createDevice(token, "work").sync();
  await createDevice(token, "notes").sync();
  const { databases, openDatabase } = await readUser(user.id, headers);
  expect(databases.map((database) => database.name)).toEqual(["notes", "work"]);
  expect(databases[0]?.sizeBytes).toBeGreaterThan(0);
  expect(openDatabase?.name).toBe("notes");

  const userPath = `/api/admin/users/${user.id}`;
  await call("DELETE", userPath, { headers });
  expect((await call("GET", userPath, { headers })).status).toBe(404);
  expect(readdirSync(usersDir)).not.toContain(user.id);
});

test("the admin reads what a user's database holds, up to 100 records a collection", async () => {
  const headers = await signInAsAdmin();
  const { user, token } = await createSignedInUser("contents@example.com");
  const device = createDevice(token, "notes");
  for (let i = 0; i < 101; i++) {
    device.add(`n${String(i).padStart(3, "0")}`, `note ${i}`);
  }
  await device.sync();
  await createDevice(token, "a-first-one").sync();

  const response = await call(
    "GET",
    `/api/admin/users/${user.id}?database=notes`,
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
  await createDevice(owner.token, "notes").sync();
  await createDevice(other.token, "work").sync();

  const names = ["notes", `..%2F${owner.user.id}%2Fnotes`];
  for (const name of names) {
    const path = `/api/admin/users/${other.user.id}?database=${name}`;
    expect((await call("GET", path, { headers })).status).toBe(404);
  }
  expect(readdirSync(path.join(usersDir, other.user.id))).toEqual([
    "work.starling",
  ]);
});

test("an ID that isn't a user's never reaches the file system", async () => {
  const headers = await signInAsAdmin();
  const { token } = await createSignedInUser("bystander@example.com");
  await createDevice(token, "notes").sync();

  const escape = "/api/admin/users/..%2F";
  expect((await call("GET", escape, { headers })).status).toBe(404);
  expect((await call("DELETE", escape, { headers })).status).toBe(404);
  expect(readdirSync(usersDir)).not.toBeEmpty();
});

test("managing users needs the admin, not a user token", async () => {
  const user = await createUser(
    db,
    keysFor("plain@example.com"),
    Date.now(),
  );
  if (!user) throw new Error("expected a new user");
  const headers = bearer(issueToken(db, user.id, Date.now()).token);

  expect((await call("GET", "/api/admin/users", { headers })).status).toBe(401);
  expect(
    (await call("GET", `/api/admin/users/${user.id}`, { headers })).status,
  ).toBe(401);
  expect(
    (await call("POST", `/api/admin/users/${user.id}/reset`, { headers }))
      .status,
  ).toBe(401);
  expect(
    (await call("DELETE", `/api/admin/users/${user.id}`, { headers })).status,
  ).toBe(401);
});

test("the dashboard's name can be read signed out, for its sign-in page", async () => {
  const response = await call("GET", "/api/admin/dashboard-name");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ name: dashboardName });
});

test("only the right admin password sets a session cookie", async () => {
  const wrong = await call("POST", "/api/admin/session", {
    body: { password: "wrong" },
  });
  expect(wrong.status).toBe(401);
  expect(wrong.headers.get("set-cookie")).toBeNull();

  const right = await call("POST", "/api/admin/session", {
    body: { password: adminPassword },
  });
  const cookie = right.headers.get("set-cookie");
  expect(cookie).toContain("HttpOnly");
  expect(cookie).toContain("Secure");
  expect(cookie).toContain("SameSite=Strict");
});

test("an admin session ends at its expiry, if altered, or when the password changes", () => {
  const key = deriveSessionKey(adminPassword);
  const token = createSessionToken(key, 0);
  const signature = token.split(".")[1];

  expect(isSessionTokenValid(key, token, SESSION_DURATION_MS - 1)).toBe(true);
  expect(isSessionTokenValid(key, token, SESSION_DURATION_MS)).toBe(false);
  expect(
    isSessionTokenValid(key, `${SESSION_DURATION_MS * 2}.${signature}`, 0),
  ).toBe(false);
  expect(
    isSessionTokenValid(deriveSessionKey("a new password"), token, 0),
  ).toBe(false);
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
  const device = createDevice(token, "notes");
  device.add("n1", "still here");
  await device.sync();

  const created = await call("POST", `/api/admin/users/${user.id}/reset`, {
    headers,
  });
  const { secret } = ((await created.json()) as { reset: Reset }).reset;
  const { recoveryWrappedKey, ...keys } = newKeys;
  const recover = () =>
    call("POST", "/api/reset/recover", { body: { secret, keys } });

  const statuses = (await Promise.all([recover(), recover()])).map(
    (response) => response.status,
  );
  expect(statuses.sort()).toEqual([204, 404]);

  expect(
    (await call("GET", "/api/auth/user", { headers: bearer(token) })).status,
  ).toBe(401);
  expect(
    (await call("POST", "/api/auth/sign-in", { body: keysFor(email) })).status,
  ).toBe(401);
  const signIn = await call("POST", "/api/auth/sign-in", {
    body: { email, authKey: keys.authKey },
  });
  const session = (await signIn.json()) as Session;
  expect(session.wrappedKey).toBe(keys.wrappedKey);
  const newDevice = createDevice(session.token, "notes");
  await newDevice.sync();
  expect(newDevice.texts()).toEqual(["still here"]);

  // The recovery code still works next time.
  const next = createReset(db, user.id, Date.now());
  expect(findUserByReset(db, next.secret, Date.now())).toMatchObject({
    recoveryWrappedKey: keysFor(email).recoveryWrappedKey,
  });
});

test("a password replaced while it's being checked doesn't sign in", async () => {
  const { user } = await createSignedInUser("races@example.com");
  const signIn = startSession(db, keysFor(user.email), Date.now());
  db.query("UPDATE users SET auth_key_hash = 'new' WHERE id = ?").run(user.id);
  expect(await signIn).toBeNull();
});

test("starting over deletes the user's data, and gives them a new ID", async () => {
  const email = "starts.over@example.com";
  const { user, token } = await createSignedInUser(email);
  await createDevice(token, "notes").sync();
  const { secret } = createReset(db, user.id, Date.now());

  await call("POST", "/api/reset/start-over", {
    body: { secret, keys: newKeys },
  });

  expect(readdirSync(usersDir)).not.toContain(user.id);
  expect(findUserByToken(db, token, Date.now())).toBeNull();
  const signIn = await call("POST", "/api/auth/sign-in", {
    body: { email, authKey: newKeys.authKey },
  });
  expect(((await signIn.json()) as Session).user.id).not.toBe(user.id);
});

test("a reset link expires, and stops working when another is made", async () => {
  const { user } = await createSignedInUser("links@example.com");
  const first = createReset(db, user.id, 0);
  expect(findUserByReset(db, first.secret, RESET_DURATION_MS - 1)).not.toBeNull();
  expect(findUserByReset(db, first.secret, RESET_DURATION_MS)).toBeNull();

  createReset(db, user.id, 0);
  expect(findUserByReset(db, first.secret, 1)).toBeNull();
});

test("changing an email and password keeps the user's data, and signs them out elsewhere", async () => {
  const email = "changes@example.com";
  const { user, token } = await createSignedInUser(email);
  const device = createDevice(token, "notes");
  device.add("n1", "still here");
  await device.sync();
  const reset = createReset(db, user.id, Date.now());

  const next = {
    email: "changed@example.com",
    authKey: newKeys.authKey,
    wrappedKey: newKeys.wrappedKey,
  };
  const response = await call("POST", "/api/auth/change-credentials", {
    body: { current: keysFor(email), next },
  });
  expect(response.status).toBe(200);
  const session = (await response.json()) as Session;
  expect(session.user).toEqual({ ...user, email: next.email });

  expect(findUserByToken(db, token, Date.now())).toBeNull();
  expect(findUserByReset(db, reset.secret, Date.now())).toBeNull();
  expect(await startSession(db, keysFor(email), Date.now())).toBeNull();
  expect(await startSession(db, next, Date.now())).toMatchObject({
    wrappedKey: next.wrappedKey,
  });
  const newDevice = createDevice(session.token, "notes");
  await newDevice.sync();
  expect(newDevice.texts()).toEqual(["still here"]);

  // The recovery code still works.
  const nextReset = createReset(db, user.id, Date.now());
  expect(findUserByReset(db, nextReset.secret, Date.now())).toMatchObject({
    recoveryWrappedKey: keysFor(email).recoveryWrappedKey,
  });
});

test("a taken email or wrong password changes nothing", async () => {
  await createUser(db, keysFor("occupied@example.com"), 0);
  const email = "unchanged@example.com";
  const { token } = await createSignedInUser(email);
  const { authKey, wrappedKey } = newKeys;
  const statusFor = async (currentAuthKey: string, nextEmail: string) => {
    const response = await call("POST", "/api/auth/change-credentials", {
      body: {
        current: { email, authKey: currentAuthKey },
        next: { email: nextEmail, authKey, wrappedKey },
      },
    });
    return response.status;
  };

  expect(await statusFor(keysFor(email).authKey, "Occupied@example.com")).toBe(409);
  expect(await statusFor("b".repeat(43), "free@example.com")).toBe(401);
  expect(findUserByToken(db, token, Date.now())).toMatchObject({ email });
  expect(await startSession(db, keysFor(email), Date.now())).not.toBeNull();
});

test("a user deletes their account and data, but only with their password", async () => {
  const email = "leaves@example.com";
  const { user, token } = await createSignedInUser(email);
  await createDevice(token, "notes").sync();
  const deleteAccount = async (authKey: string) =>
    (await call("POST", "/api/auth/delete-account", { body: { email, authKey } }))
      .status;

  expect(await deleteAccount("b".repeat(43))).toBe(401);
  expect(readdirSync(usersDir)).toContain(user.id);
  expect(findUserByToken(db, token, Date.now())).toEqual(user);

  expect(await deleteAccount(keysFor(email).authKey)).toBe(204);
  expect(readdirSync(usersDir)).not.toContain(user.id);
  expect(findUserByToken(db, token, Date.now())).toBeNull();
  expect(await startSession(db, keysFor(email), Date.now())).toBeNull();
});
