import { openMemory, sync, type SyncReply } from "@byearlybird/starling-db";
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { expect, test, vi } from "vite-plus/test";
import {
  createSessionToken,
  deriveSessionKey,
  isSessionTokenValid,
  SESSION_DURATION_MS,
} from "./admin-session";
import { createAccountsApi, createSyncApi } from "./api";
import type { Reset, Session, User, UserDetails } from "@starling/contract";
import { SyncedDatabase } from "../synced-database";
import {
  accounts,
  fetchStarling,
  readStored,
  withDatabase,
} from "./test-starling";
import { findSyncedDatabase, listUserDatabases } from "./user-databases";
import {
  createReset,
  createUser,
  deleteUser,
  findUserByReset,
  findUserByToken,
  issueToken,
  RESET_DURATION_MS,
  startSession,
  TOKEN_DURATION_MS,
} from "./user-store";

const adminPassword = env.ADMIN_PASSWORD;

function createRequest(
  method: string,
  path: string,
  options: {
    body?: unknown;
    headers?: Record<string, string>;
    origin?: string;
  } = {},
): Request {
  return new Request(new URL(path, options.origin ?? "http://localhost"), {
    method,
    headers: { "content-type": "application/json", ...options.headers },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
}

function call(...request: Parameters<typeof createRequest>) {
  return fetchStarling(createRequest(...request));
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
  const first = await signUp.json<Session>();
  expect(first.user.email).toBe("ada@example.com");

  const signIn = await call("POST", "/api/auth/sign-in", {
    body: keysFor("ada@example.com"),
  });
  const second = await signIn.json<Session>();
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
  await withDatabase((db) => createUser(db, keysFor("taken@example.com"), 0));
  const statusFor = async (body: unknown) =>
    (await call("POST", "/api/auth/sign-up", { body })).status;

  expect(await statusFor(keysFor("TAKEN@example.com"))).toBe(409);
  expect(await statusFor(keysFor("nope"))).toBe(400);
  const { recoveryWrappedKey, ...unrecoverable } = keysFor("new@example.com");
  expect(await statusFor(unrecoverable)).toBe(400);
  expect(await statusFor(null)).toBe(400);
});

test("a wrong password and an unknown email look the same", async () => {
  await withDatabase((db) => createUser(db, keysFor("known@example.com"), 0));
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

test("a user token expires", () =>
  withDatabase(async (db) => {
    const user = createUser(db, keysFor("expiring@example.com"), 0);
    if (!user) throw new Error("expected a new user");
    const { token } = issueToken(db, user.id, 0);
    expect(findUserByToken(db, token, TOKEN_DURATION_MS - 1)).toEqual(user);
    expect(findUserByToken(db, token, TOKEN_DURATION_MS)).toBeNull();
  }));

test("a token in use outlives its first expiry, but an expired one stays expired", async () => {
  const user = await withDatabase((db) =>
    createUser(db, keysFor("renew@example.com"), 0),
  );
  const nowMs = Date.now();
  const almostExpired = nowMs - TOKEN_DURATION_MS + 60_000;
  const { token, expiresAtMs } = await withDatabase((db) =>
    issueToken(db, user!.id, almostExpired),
  );
  const askWhose = () =>
    call("GET", "/api/auth/user", { headers: bearer(token) });

  expect((await askWhose()).status).toBe(200);
  expect(
    await withDatabase((db) => findUserByToken(db, token, expiresAtMs)),
  ).toEqual(user);

  await withDatabase((db) =>
    db.sql.exec(
      "UPDATE tokens SET expires_at_ms = ? WHERE user_id = ?",
      nowMs - 1,
      user!.id,
    ),
  );
  expect((await askWhose()).status).toBe(401);
  expect((await askWhose()).status).toBe(401);
});

test("the auth and sync APIs can be called from any origin, or only from those listed", async () => {
  const allowed = "https://app.example.com";
  const elsewhere = "https://elsewhere.example";
  const allowedOrigins = [allowed, "http://localhost:3001"];
  const callRestricted = (request: Request) => {
    if (request.url.includes("/api/databases/")) {
      return createSyncApi(allowedOrigins)(request);
    }
    return withDatabase((db) =>
      createAccountsApi({
        db,
        adminPassword,
        allowedOrigins,
        dashboardName: "Starling",
      })(request),
    );
  };
  for (const [method, path] of [
    ["OPTIONS", "/api/auth/sign-in"],
    ["GET", "/api/auth/user"],
    ["OPTIONS", "/api/databases/notes/sync"],
    ["POST", "/api/databases/notes/sync"],
  ] as const) {
    const requestFrom = (origin: string) =>
      createRequest(method, path, { headers: { origin } });

    const open = (await fetchStarling(requestFrom(elsewhere))).headers;
    expect(open.get("access-control-allow-origin")).toBe("*");
    if (method === "OPTIONS") {
      expect(open.get("access-control-allow-headers")).toContain(
        "Authorization",
      );
    }

    const listed = (await callRestricted(requestFrom(allowed))).headers;
    expect(listed.get("access-control-allow-origin")).toBe(allowed);
    expect(listed.get("vary")).toContain("Origin");
    const unlisted = (await callRestricted(requestFrom(elsewhere))).headers;
    expect(unlisted.get("access-control-allow-origin")).toBeNull();
    expect(unlisted.get("vary")).toContain("Origin");
  }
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
    await refusal("/api/auth/sign-up", {
      email: "nope",
      authKey: "a raw password",
      wrappedKey: "",
      recoveryWrappedKey: "r".repeat(80),
    }),
  ).toMatchObject({
    code: "BAD_REQUEST",
    message:
      "Expected an email address; Expected an authKey from @byearlybird/starling-client, never the password itself; Expected a wrappedKey and a recoveryWrappedKey from @byearlybird/starling-client",
  });
  expect(await refusal("/api/nope", {})).toMatchObject({ code: "NOT_FOUND" });
});

test("too many attempts are refused, invalid ones included, until a stated time", async () => {
  // Its own, so that no other test runs out of attempts.
  const limited = exports.Accounts.getByName("limited");
  const attempt = () =>
    limited.fetch(createRequest("POST", "/api/auth/sign-in", { body: {} }));
  for (let i = 0; i < 20; i++) expect((await attempt()).status).toBe(400);

  const refused = await attempt();
  expect(refused.status).toBe(429);
  expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
  expect(refused.headers.get("access-control-allow-origin")).toBe("*");
});

function createSignedInUser(email: string) {
  return withDatabase(async (db) => {
    const user = createUser(db, keysFor(email), 0);
    if (!user) throw new Error("expected a new user");
    return { user, token: issueToken(db, user.id, Date.now()).token };
  });
}

const findTokenUser = (token: string) =>
  withDatabase((db) => findUserByToken(db, token, Date.now()));

const databasesOf = (userId: string) =>
  withDatabase((db) => listUserDatabases(db, userId));

const trySignIn = (keys: Parameters<typeof startSession>[1]) =>
  withDatabase((db) => startSession(db, keys, Date.now()));

/** Starling deletes the data just after it answers. */
const expectDataDeleted = (userId: string, name: string) =>
  vi.waitFor(async () => expect(await readStored(userId, name)).toBe(""));

/** A copy of a database, as an app on one of the user's devices holds it. */
async function openDevice(token: string, database: string) {
  const copy = await openMemory<{ notes: { text: string } }>();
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
        return response.json<SyncReply>();
      }),
  };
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
    (await call("POST", `/api/databases/${name}/sync`, { headers, body: {} }))
      .status;

  expect(await statusFor("notes", bearer("wrong"))).toBe(401);
  for (const name of ["..%2Fescape", "a.b", "Notes", "a".repeat(65)]) {
    expect(await statusFor(name)).toBe(400);
  }
});

test("a sync request that StarlingDB can't read is refused, with the reason", async () => {
  const { token } = await createSignedInUser("unreadable@example.com");
  const refusalOf = async (body: string, type = "application/json") => {
    const response = await fetchStarling(
      "http://localhost/api/databases/notes/sync",
      {
        method: "POST",
        headers: { "content-type": type, ...bearer(token) },
        body,
      },
    );
    expect(response.status).toBe(400);
    return (await response.json<{ message: string }>()).message;
  };

  expect(await refusalOf("not json")).toContain("Malformed");
  expect(await refusalOf('{"v":3}', "text/csv")).toContain("JSON");
  expect(await refusalOf('{"v":3,"ranges":"abc"}')).toContain("`ranges`");
  expect(await refusalOf('{"v":2}')).toContain("version 2");
  // A bad record is the request's fault too, and not damage in the server's file.
  const changes = [{ collection: "notes", id: "a", record: "nonsense" }];
  expect(await refusalOf(JSON.stringify({ v: 3, changes }))).toContain(
    "notes/a",
  );
});

async function readUser(
  userId: string,
  headers: Record<string, string>,
): Promise<UserDetails> {
  const response = await call("GET", `/api/admin/users/${userId}`, { headers });
  return await response.json<UserDetails>();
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
    const list = await call("GET", "/api/admin/users", { headers });
    return (await list.json<{ users: User[] }>()).users;
  };
  expect(await listUsers()).toContainEqual(user);

  const userPath = `/api/admin/users/${user.id}`;
  expect((await call("DELETE", userPath, { headers })).status).toBe(204);
  expect(await listUsers()).not.toContainEqual(user);
  expect(await findTokenUser(token)).toBeNull();
  expect((await call("GET", userPath, { headers })).status).toBe(404);
  await expectDataDeleted(user.id, "notes");
  await expectDataDeleted(user.id, "work");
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
    `/api/admin/users/${user.id}?database=notes`,
    { headers },
  );
  const { openDatabase } = await response.json<UserDetails>();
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
    const path = `/api/admin/users/${other.user.id}?database=${name}`;
    expect((await call("GET", path, { headers })).status).toBe(404);
  }
  expect(await databasesOf(other.user.id)).toMatchObject([{ name: "work" }]);
});

test("managing users needs the admin, not a user token", async () => {
  const { user, token } = await createSignedInUser("plain@example.com");
  const headers = bearer(token);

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
  expect(await response.json()).toEqual({ name: "Acme" });
});

test("only the right admin password sets a session cookie", async () => {
  const wrong = await call("POST", "/api/admin/session", {
    body: { password: "wrong" },
  });
  expect(wrong.status).toBe(401);
  expect(wrong.headers.get("set-cookie")).toBeNull();

  const right = await call("POST", "/api/admin/session", {
    body: { password: adminPassword },
    // Not localhost, where the cookie isn't Secure.
    origin: "https://starling.example.com",
  });
  const cookie = right.headers.get("set-cookie");
  expect(cookie).toContain("HttpOnly");
  expect(cookie).toContain("Secure");
  expect(cookie).toContain("SameSite=Strict");
});

test("an admin session ends at its expiry, if altered, or when the password changes", () => {
  const secret = crypto.getRandomValues(new Uint8Array(32));
  const key = deriveSessionKey(secret, adminPassword);
  const token = createSessionToken(key, 0);
  const signature = token.split(".")[1];

  expect(isSessionTokenValid(key, token, SESSION_DURATION_MS - 1)).toBe(true);
  expect(isSessionTokenValid(key, token, SESSION_DURATION_MS)).toBe(false);
  expect(
    isSessionTokenValid(key, `${SESSION_DURATION_MS * 2}.${signature}`, 0),
  ).toBe(false);
  expect(
    isSessionTokenValid(deriveSessionKey(secret, "a new password"), token, 0),
  ).toBe(false);
});

test("an admin stays signed in when Starling restarts", async () => {
  const headers = await signInAsAdmin();
  const response = await withDatabase((db) => {
    const restarted = createAccountsApi({
      db,
      adminPassword,
      allowedOrigins: "*",
      dashboardName: "Acme",
    });
    return restarted(createRequest("GET", "/api/admin/session", { headers }));
  });
  expect(await response.json()).toEqual({ signedIn: true });
});

test("an admin's session is no good to another Starling with the same password", () => {
  const keyOf = (secret: string) =>
    deriveSessionKey(new TextEncoder().encode(secret), adminPassword);
  const token = createSessionToken(keyOf("one"), 0);
  expect(isSessionTokenValid(keyOf("other"), token, 0)).toBe(false);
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

  const created = await call("POST", `/api/admin/users/${user.id}/reset`, {
    headers,
  });
  const { secret } = (await created.json<{ reset: Reset }>()).reset;
  const { recoveryWrappedKey, ...keys } = newKeys;
  const recover = () =>
    call("POST", "/api/reset/recover", { body: { secret, keys } });

  const statuses = (await Promise.all([recover(), recover()])).map(
    (response) => response.status,
  );
  expect(statuses.toSorted((a, b) => a - b)).toEqual([204, 404]);

  expect(
    (await call("GET", "/api/auth/user", { headers: bearer(token) })).status,
  ).toBe(401);
  expect(
    (await call("POST", "/api/auth/sign-in", { body: keysFor(email) })).status,
  ).toBe(401);
  const signIn = await call("POST", "/api/auth/sign-in", {
    body: { email, authKey: keys.authKey },
  });
  const session = await signIn.json<Session>();
  expect(session.wrappedKey).toBe(keys.wrappedKey);
  const newDevice = await openDevice(session.token, "notes");
  await newDevice.sync();
  expect(newDevice.texts()).toEqual(["still here"]);

  // The recovery code still works next time.
  const next = await withDatabase((db) => createReset(db, user.id, Date.now()));
  expect(
    await withDatabase((db) => findUserByReset(db, next.secret, Date.now())),
  ).toMatchObject({
    recoveryWrappedKey: keysFor(email).recoveryWrappedKey,
  });
});

test("starting over deletes the user's data, and gives them a new ID", async () => {
  const email = "starts.over@example.com";
  const { user, token } = await createSignedInUser(email);
  await createDatabase(token, "notes");
  const { secret } = await withDatabase((db) =>
    createReset(db, user.id, Date.now()),
  );

  await call("POST", "/api/reset/start-over", {
    body: { secret, keys: newKeys },
  });

  await expectDataDeleted(user.id, "notes");
  expect(await findTokenUser(token)).toBeNull();
  const signIn = await call("POST", "/api/auth/sign-in", {
    body: { email, authKey: newKeys.authKey },
  });
  expect((await signIn.json<Session>()).user.id).not.toBe(user.id);
});

test("a reset link expires, and stops working when another is made", () =>
  withDatabase(async (db) => {
    const user = createUser(db, keysFor("links@example.com"), 0);
    if (!user) throw new Error("expected a new user");
    const first = createReset(db, user.id, 0);
    expect(
      findUserByReset(db, first.secret, RESET_DURATION_MS - 1),
    ).not.toBeNull();
    expect(findUserByReset(db, first.secret, RESET_DURATION_MS)).toBeNull();

    createReset(db, user.id, 0);
    expect(findUserByReset(db, first.secret, 1)).toBeNull();
  }));

test("changing an email and password keeps the user's data, and signs them out elsewhere", async () => {
  const email = "changes@example.com";
  const { user, token } = await createSignedInUser(email);
  const device = await openDevice(token, "notes");
  device.add("n1", "still here");
  await device.sync();
  const reset = await withDatabase((db) =>
    createReset(db, user.id, Date.now()),
  );

  const next = {
    email: "changed@example.com",
    authKey: newKeys.authKey,
    wrappedKey: newKeys.wrappedKey,
  };
  const response = await call("POST", "/api/auth/change-credentials", {
    body: { current: keysFor(email), next },
  });
  expect(response.status).toBe(200);
  const session = await response.json<Session>();
  expect(session.user).toEqual({ ...user, email: next.email });

  expect(await findTokenUser(token)).toBeNull();
  expect(
    await withDatabase((db) => findUserByReset(db, reset.secret, Date.now())),
  ).toBeNull();
  expect(await trySignIn(keysFor(email))).toBeNull();
  expect(await trySignIn(next)).toMatchObject({
    wrappedKey: next.wrappedKey,
  });
  const newDevice = await openDevice(session.token, "notes");
  await newDevice.sync();
  expect(newDevice.texts()).toEqual(["still here"]);

  // The recovery code still works.
  const nextReset = await withDatabase((db) =>
    createReset(db, user.id, Date.now()),
  );
  expect(
    await withDatabase((db) =>
      findUserByReset(db, nextReset.secret, Date.now()),
    ),
  ).toMatchObject({
    recoveryWrappedKey: keysFor(email).recoveryWrappedKey,
  });
});

test("a taken email or wrong password changes nothing", async () => {
  await withDatabase((db) =>
    createUser(db, keysFor("occupied@example.com"), 0),
  );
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

  expect(await statusFor(keysFor(email).authKey, "Occupied@example.com")).toBe(
    409,
  );
  expect(await statusFor("b".repeat(43), "free@example.com")).toBe(401);
  expect(await findTokenUser(token)).toMatchObject({ email });
  expect(await trySignIn(keysFor(email))).not.toBeNull();
});

test("a user deletes their account and data, but only with their password", async () => {
  const email = "leaves@example.com";
  const { user, token } = await createSignedInUser(email);
  await createDatabase(token, "notes");
  const deleteAccount = async (authKey: string) =>
    (
      await call("POST", "/api/auth/delete-account", {
        body: { email, authKey },
      })
    ).status;

  expect(await deleteAccount("b".repeat(43))).toBe(401);
  expect(await databasesOf(user.id)).toHaveLength(1);
  expect(await findTokenUser(token)).toEqual(user);

  expect(await deleteAccount(keysFor(email).authKey)).toBe(204);
  await expectDataDeleted(user.id, "notes");
  expect(await findTokenUser(token)).toBeNull();
  expect(await trySignIn(keysFor(email))).toBeNull();
});

test("a sync that arrives after its user was deleted doesn't bring the data back", async () => {
  const { user, token } = await createSignedInUser("late@example.com");
  const device = await openDevice(token, "notes");
  device.add("n1", "on its way");
  await device.sync();
  const headers = await signInAsAdmin();
  await call("DELETE", `/api/admin/users/${user.id}`, { headers });
  await expectDataDeleted(user.id, "notes");

  const result = await findSyncedDatabase(user.id, "notes").answerSync({
    v: 3,
  });
  expect(result).toEqual({ kind: "deleted" });
  expect(await readStored(user.id, "notes")).toBe("");
});

test("data that couldn't be deleted with its user is tried again", async () => {
  const { user, token } = await createSignedInUser("retried@example.com");
  await createDatabase(token, "notes");
  await createDatabase(token, "work");
  const failure = vi
    .spyOn(SyncedDatabase.prototype, "delete")
    .mockRejectedValueOnce(new Error("unreachable"));
  vi.spyOn(console, "error").mockImplementationOnce(() => {});

  await withDatabase((db) => deleteUser(db, user.id));
  await vi.waitFor(async () => {
    await runDurableObjectAlarm(accounts);
    expect(await readStored(user.id, "notes")).toBe("");
    expect(await readStored(user.id, "work")).toBe("");
  });
  expect(failure).toHaveBeenCalledTimes(3);
});

test("a sync that fails partway changes nothing", async () => {
  const { user, token } = await createSignedInUser("partway@example.com");
  const device = await openDevice(token, "notes");
  device.add("n1", "from before");
  await device.sync();
  const before = await readStored(user.id, "notes");

  const database = findSyncedDatabase(user.id, "notes");
  await runInDurableObject(database, (instance, { storage }) => {
    vi.spyOn(storage.kv, "put").mockImplementationOnce(() => {
      throw new Error("the disk is full");
    });
    expect(() =>
      instance.answerSync({
        v: 3,
        changes: [
          {
            collection: "notes",
            id: "n2",
            record: '1.c9c5968f1c72\ntext "half written"',
          },
        ],
      }),
    ).toThrow("the disk is full");
  });
  expect(await readStored(user.id, "notes")).toBe(before);
});
