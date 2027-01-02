import { afterAll, expect, test } from "bun:test";
import { openDatabase } from "./database";
import {
  createReset,
  createUser,
  findUserByReset,
  findUserByToken,
  issueToken,
  RESET_DURATION_MS,
  startSession,
  TOKEN_DURATION_MS,
} from "./user-store";

const db = openDatabase(":memory:");
afterAll(() => db.close());

const authKey = "a".repeat(43);

async function createTestUser(email: string) {
  const keys = { authKey, wrappedKey: "w", recoveryWrappedKey: "r" };
  const user = await createUser(db, { email, ...keys }, 0);
  if (!user) throw new Error("expected a new user");
  return user;
}

test("a user token expires", async () => {
  const user = await createTestUser("expiring@example.com");
  const { token } = issueToken(db, user.id, 0);
  expect(findUserByToken(db, token, TOKEN_DURATION_MS - 1)).toEqual(user);
  expect(findUserByToken(db, token, TOKEN_DURATION_MS)).toBeNull();
});

test("a reset link expires, and stops working when another is made", async () => {
  const user = await createTestUser("links@example.com");
  const first = createReset(db, user.id, 0);
  expect(
    findUserByReset(db, first.secret, RESET_DURATION_MS - 1),
  ).not.toBeNull();
  expect(findUserByReset(db, first.secret, RESET_DURATION_MS)).toBeNull();

  createReset(db, user.id, 0);
  expect(findUserByReset(db, first.secret, 1)).toBeNull();
});

test("a password replaced while it's being checked doesn't sign in", async () => {
  const { id, email } = await createTestUser("races@example.com");
  const signIn = startSession(db, { email, authKey }, Date.now());
  db.run("UPDATE users SET auth_key_hash = 'new' WHERE id = ?", id);
  expect(await signIn).toBeNull();
});
