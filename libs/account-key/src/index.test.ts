import { expect, test } from "bun:test";
import {
  createAccountKey,
  derivePasswordKeys,
  recoverAccountKey,
  rewrapAccountKey,
  unwrapAccountKey,
} from "./index";

const login = { email: "ada@example.com", password: "correct horse battery" };

// Every account's keys are stored in this form. If this fails, they are all locked out of their data:
// fix the code, not the values.
test("a stored wrapped key opens with its login", async () => {
  const { authKey, wrappingKey } = await derivePasswordKeys(login);
  expect(authKey).toBe("C1wzHymypiH2qFU_2LZQBg7VCjCHBc9JkSsK8nB7xk4");

  const accountKey = await unwrapAccountKey(
    "DJASw_7q-vezg1BbIMJuDxX4CzJ78BQlRLpZj0zUKevSRoTAI8n0nkeoOsak2_pz3_SFan5GDCP8L21j",
    wrappingKey,
  );
  expect(accountKey.toHex()).toBe(
    "07e038342a762a70a08e8fcbd1d070b7c2632bdcd74c12bee317db3ef2d7dbd2",
  );
});

test("a new device gets the same key, however the email is typed", async () => {
  const account = await createAccountKey(login);
  const { authKey, wrappingKey } = await derivePasswordKeys({
    ...login,
    email: " Ada@Example.com",
  });
  const accountKey = await unwrapAccountKey(
    account.keys.wrappedKey,
    wrappingKey,
  );

  expect(authKey).toBe(account.keys.authKey);
  expect(accountKey).toEqual(account.accountKey);
});

test("a wrong password neither signs in nor unwraps", async () => {
  const account = await createAccountKey(login);
  const wrong = await derivePasswordKeys({ ...login, password: "a guess" });

  expect(wrong.authKey).not.toBe(account.keys.authKey);
  await expect(
    unwrapAccountKey(account.keys.wrappedKey, wrong.wrappingKey),
  ).rejects.toThrow();
});

test("a password under 12 characters is refused", async () => {
  const account = await createAccountKey(login);
  const short = { ...login, password: "elevenchars" };

  await expect(createAccountKey(short)).rejects.toThrow(RangeError);
  await expect(rewrapAccountKey(account.accountKey, short)).rejects.toThrow(
    RangeError,
  );
  await expect(
    recoverAccountKey({
      recoveryWrappedKey: account.keys.recoveryWrappedKey,
      recoveryCode: account.recoveryCode,
      login: short,
    }),
  ).rejects.toThrow(RangeError);
});

test("a recovery code sets a new password and keeps the account key, however it's typed", async () => {
  const account = await createAccountKey(login);
  const newLogin = { ...login, password: "a brand new password" };
  const recovered = await recoverAccountKey({
    recoveryWrappedKey: account.keys.recoveryWrappedKey,
    recoveryCode: account.recoveryCode.toLowerCase().replaceAll("-", " "),
    login: newLogin,
  });
  if (!recovered) throw new Error("expected the code to work");

  const { authKey, wrappingKey } = await derivePasswordKeys(newLogin);
  expect(recovered.authKey).toBe(authKey);
  const accountKey = await unwrapAccountKey(recovered.wrappedKey, wrappingKey);
  expect(accountKey).toEqual(account.accountKey);
});

test("another account's recovery code recovers nothing", async () => {
  const account = await createAccountKey(login);
  const another = await createAccountKey(login);
  const recovered = await recoverAccountKey({
    recoveryWrappedKey: account.keys.recoveryWrappedKey,
    recoveryCode: another.recoveryCode,
    login,
  });
  expect(recovered).toBeNull();
});

test("a new email and password keep the account key", async () => {
  const account = await createAccountKey(login);
  const newLogin = {
    email: "ada@new.example",
    password: "a brand new password",
  };
  const changed = await rewrapAccountKey(account.accountKey, newLogin);

  const next = await derivePasswordKeys(newLogin);
  expect(changed.authKey).toBe(next.authKey);
  const accountKey = await unwrapAccountKey(
    changed.wrappedKey,
    next.wrappingKey,
  );
  expect(accountKey).toEqual(account.accountKey);
});

// Every recovery copy is stored in this form. If this fails, every saved recovery code has stopped
// working: fix the code, not the values.
test("a stored recovery copy opens with its recovery code", async () => {
  const keys = await recoverAccountKey({
    recoveryWrappedKey:
      "StMj7hk-A9QcqsY8tQtIlPw4vqx9JgxUORg18MJr4vvy2H2GERTYWz-JGHFRy8DrmVFzBAH2u4q4MKv7",
    recoveryCode: "GKVM-5ZE1-9Y41-B3PK-CSME-CJP1-6X4H-0HT8",
    login,
  });
  if (!keys) throw new Error("expected the code to work");
  const { wrappingKey } = await derivePasswordKeys(login);
  const accountKey = await unwrapAccountKey(keys.wrappedKey, wrappingKey);
  expect(accountKey.toHex()).toBe(
    "66f6ee16cca1ef41a3f0dab0a1aa5b4d9d187875d521dd93fd1eb64a76a34074",
  );
});
