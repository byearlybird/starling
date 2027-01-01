import { evictDurableObject } from "cloudflare:test";
import { expect, test } from "vite-plus/test";
import { accounts, withDatabase } from "./api/test-starling";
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
  await evictDurableObject(accounts);
  expect(await withDatabase((db) => findUser(db, user.id))).toEqual(user);
});
