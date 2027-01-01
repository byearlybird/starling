import { evictDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { expect, test } from "vitest";
import { fetchStarling, starling, withDatabase } from "./api/test-starling";
import { createUser, findUser } from "./api/user-store";

test("users outlast a restart", async () => {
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
  if (!user) throw new Error("expected a new user");
  await evictDurableObject(starling);
  expect(await withDatabase((db) => findUser(db, user.id))).toEqual(user);
});

test("every path under /admin is the dashboard, and its files are there", async () => {
  const page = await fetchStarling("http://localhost/admin/users/any");
  const script = /src="([^"]+)"/.exec(await page.text())?.[1] ?? "";
  const file = await env.ASSETS.fetch(new URL(script, "http://localhost"));
  expect(file.headers.get("content-type")).toContain("javascript");

  const elsewhere = await fetchStarling("http://localhost/elsewhere");
  expect(elsewhere.status).toBe(404);
});
