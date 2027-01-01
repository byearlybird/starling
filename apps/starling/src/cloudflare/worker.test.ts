import { evictDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { expect, test } from "vite-plus/test";
import { accounts, fetchStarling, withDatabase } from "../api/test-starling";
import { createUser } from "../api/user-store";

test("users, and the admin's session, outlast a restart", async () => {
  const user = await withDatabase((db) =>
    createUser(
      db,
      {
        email: "ada@example.com",
        authKey: "a".repeat(43),
        wrappedKey: "w".repeat(80),
        recoveryWrappedKey: "r".repeat(80),
      },
      0,
    ),
  );
  const signIn = await fetchStarling("http://localhost/api/admin/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
  });
  const cookie = signIn.headers.get("set-cookie")?.split(";")[0] ?? "";

  await evictDurableObject(accounts);

  const users = await fetchStarling("http://localhost/api/admin/users", {
    headers: { cookie },
  });
  expect(await users.json()).toEqual({ users: [user] });
});
