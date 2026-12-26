import { afterAll, expect, test } from "bun:test";
import {
  createSessionToken,
  deriveSessionKey,
  isSessionTokenValid,
  SESSION_DURATION_MS,
} from "./admin-session";
import { createApiRoutes } from "./api";
import type { Session, User } from "@sync/contract";
import {
  createUser,
  findUserByToken,
  issueToken,
  openDatabase,
  TOKEN_DURATION_MS,
} from "./user-store";

const adminPassword = "correct horse battery";
const db = openDatabase(":memory:");
const server = startServer();
afterAll(() => server.stop(true));

/** Each server counts rate limits afresh. */
function startServer() {
  return Bun.serve({
    port: 0,
    routes: createApiRoutes({
      db,
      adminPassword,
      secureCookie: true,
      trustProxy: "none",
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

test("a user signs up, signs in elsewhere, and signs out of one session", async () => {
  const signUp = await call("POST", "/api/auth/sign-up", {
    body: { email: "Ada@Example.com", password: "password1" },
  });
  expect(signUp.status).toBe(201);
  const first = (await signUp.json()) as Session;
  expect(first.user.email).toBe("ada@example.com");

  const signIn = await call("POST", "/api/auth/sign-in", {
    body: { email: "ada@example.com", password: "password1" },
  });
  const second = (await signIn.json()) as Session;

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
    { email: "taken@example.com", password: "password1" },
    0,
  );
  const statusFor = async (body: unknown) =>
    (await call("POST", "/api/auth/sign-up", { body })).status;

  expect(
    await statusFor({ email: "TAKEN@example.com", password: "password1" }),
  ).toBe(409);
  expect(await statusFor({ email: "nope", password: "password1" })).toBe(400);
  expect(await statusFor({ email: "new@example.com", password: "short" })).toBe(
    400,
  );
  expect(await statusFor(null)).toBe(400);
});

test("a wrong password and an unknown email look the same", async () => {
  await createUser(
    db,
    { email: "known@example.com", password: "password1" },
    0,
  );
  const wrongPassword = await call("POST", "/api/auth/sign-in", {
    body: { email: "known@example.com", password: "password2" },
  });
  const unknownEmail = await call("POST", "/api/auth/sign-in", {
    body: { email: "unknown@example.com", password: "password1" },
  });
  expect(wrongPassword.status).toBe(401);
  expect(unknownEmail.status).toBe(401);
  expect(await wrongPassword.json()).toEqual(await unknownEmail.json());
});

test("a password shorter than today's minimum can still sign in", async () => {
  const credentials = { email: "early@example.com", password: "short" };
  await createUser(db, credentials, 0);
  const signIn = await call("POST", "/api/auth/sign-in", { body: credentials });
  expect(signIn.status).toBe(200);
});

test("a user token expires", async () => {
  const user = await createUser(
    db,
    { email: "expiring@example.com", password: "password1" },
    0,
  );
  if (!user) throw new Error("expected a new user");
  const { token } = issueToken(db, user.id, 0);
  expect(findUserByToken(db, token, TOKEN_DURATION_MS - 1)).toEqual(user);
  expect(findUserByToken(db, token, TOKEN_DURATION_MS)).toBeNull();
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

test("a refusal says why, in a message fit to show", async () => {
  const refusal = async (path: string, body: unknown) =>
    (await call("POST", path, { body })).json();

  expect(
    await refusal("/api/auth/sign-up", { email: "nope", password: "short" }),
  ).toMatchObject({
    code: "BAD_REQUEST",
    message:
      "Expected an email address; Expected a password of at least 8 characters",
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

test("the admin creates a user and deletes them, revoking their tokens", async () => {
  const headers = await signInAsAdmin();
  const credentials = { email: "managed@example.com", password: "password1" };
  const created = await call("POST", "/api/admin/users", {
    headers,
    body: credentials,
  });
  expect(created.status).toBe(201);
  const { user } = (await created.json()) as { user: User };

  const signIn = await call("POST", "/api/auth/sign-in", { body: credentials });
  const { token } = (await signIn.json()) as Session;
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

test("managing users needs the admin, not a user token", async () => {
  const user = await createUser(
    db,
    { email: "plain@example.com", password: "password1" },
    Date.now(),
  );
  if (!user) throw new Error("expected a new user");
  const headers = bearer(issueToken(db, user.id, Date.now()).token);

  expect((await call("GET", "/api/admin/users", { headers })).status).toBe(401);
  expect(
    (await call("POST", "/api/admin/users", { headers, body: {} })).status,
  ).toBe(401);
  expect(
    (await call("DELETE", `/api/admin/users/${user.id}`, { headers })).status,
  ).toBe(401);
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
