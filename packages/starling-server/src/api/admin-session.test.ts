import { expect, test } from "bun:test";
import {
  createSessionToken,
  deriveSessionKey,
  isSessionTokenValid,
  SESSION_DURATION_MS,
} from "./admin-session";

test("an admin session ends at its expiry, if altered, or when the password changes", () => {
  const key = deriveSessionKey("correct horse battery");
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
