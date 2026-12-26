import { expect, test } from "bun:test";
import {
  createAccountKey,
  deriveFieldKey,
  derivePasswordKeys,
  recoverAccountKey,
  rewrapAccountKey,
  unwrapAccountKey,
} from "./index";

const login = { email: "ada@example.com", password: "correct horse battery" };

// If this fails, every account made so far is locked out of its data. Fix the code, not the values.
test("an account made by the first version still opens", async () => {
  const { authKey, wrappingKey } = await derivePasswordKeys(login);
  expect(authKey).toBe("C1wzHymypiH2qFU_2LZQBg7VCjCHBc9JkSsK8nB7xk4");

  const accountKey = await unwrapAccountKey(
    "DJASw_7q-vezg1BbIMJuDxX4CzJ78BQlRLpZj0zUKevSRoTAI8n0nkeoOsak2_pz3_SFan5GDCP8L21j",
    wrappingKey,
  );
  const fieldKey = await deriveFieldKey(accountKey, "notes");
  expect(fieldKey.toHex()).toBe(
    "c74d2c79111b4040b337dac26ea096a3a4e07d31fd44f2f93d452824fd452a33",
  );
});

test("a new device gets the same key, however the email is typed, and each app its own", async () => {
  const account = await createAccountKey(login);
  const { authKey, wrappingKey } = await derivePasswordKeys({
    ...login,
    email: " Ada@Example.com",
  });
  const accountKey = await unwrapAccountKey(account.keys.wrappedKey, wrappingKey);

  expect(authKey).toBe(account.keys.authKey);
  const notesKey = await deriveFieldKey(accountKey, "notes");
  expect(notesKey).toEqual(await deriveFieldKey(account.accountKey, "notes"));
  expect(notesKey).not.toEqual(await deriveFieldKey(accountKey, "todos"));
});

test("a wrong password neither signs in nor unwraps", async () => {
  const account = await createAccountKey(login);
  const wrong = await derivePasswordKeys({ ...login, password: "a guess" });

  expect(wrong.authKey).not.toBe(account.keys.authKey);
  await expect(
    unwrapAccountKey(account.keys.wrappedKey, wrong.wrappingKey),
  ).rejects.toThrow();
});

test("a short password can't make an account", async () => {
  await expect(
    createAccountKey({ ...login, password: "elevenchars" }),
  ).rejects.toThrow(RangeError);
});

test("a recovery code sets a new password and keeps the account key", async () => {
  const account = await createAccountKey(login);
  const newLogin = { ...login, password: "a brand new password" };
  const recover = (recoveryCode: string) =>
    recoverAccountKey({
      recoveryWrappedKey: account.keys.recoveryWrappedKey,
      recoveryCode,
      login: newLogin,
    });
  const typed = account.recoveryCode.toLowerCase().replaceAll("-", " ");
  const recovered = await recover(typed);
  if (!recovered) throw new Error("expected the code to work");

  const { authKey, wrappingKey } = await derivePasswordKeys(newLogin);
  expect(recovered.authKey).toBe(authKey);
  const accountKey = await unwrapAccountKey(recovered.wrappedKey, wrappingKey);
  expect(await deriveFieldKey(accountKey, "notes")).toEqual(
    await deriveFieldKey(account.accountKey, "notes"),
  );

  const another = await createAccountKey(login);
  expect(await recover(another.recoveryCode)).toBeNull();
});

test("a new email and password keep the account key", async () => {
  const account = await createAccountKey(login);
  const newLogin = { email: "ada@new.example", password: "a brand new password" };
  const { wrappingKey } = await derivePasswordKeys(login);
  const rewrap = (nextLogin: typeof login) =>
    rewrapAccountKey({
      wrappedKey: account.keys.wrappedKey,
      wrappingKey,
      login: nextLogin,
    });
  const changed = await rewrap(newLogin);

  const next = await derivePasswordKeys(newLogin);
  expect(changed.authKey).toBe(next.authKey);
  const accountKey = await unwrapAccountKey(changed.wrappedKey, next.wrappingKey);
  expect(await deriveFieldKey(accountKey, "notes")).toEqual(
    await deriveFieldKey(account.accountKey, "notes"),
  );

  await expect(rewrap({ ...newLogin, password: "elevenchars" })).rejects.toThrow(
    RangeError,
  );
});

// As above: if this fails, every recovery code saved so far has stopped working.
test("a recovery code made by the first version still works", async () => {
  const keys = await recoverAccountKey({
    recoveryWrappedKey:
      "StMj7hk-A9QcqsY8tQtIlPw4vqx9JgxUORg18MJr4vvy2H2GERTYWz-JGHFRy8DrmVFzBAH2u4q4MKv7",
    recoveryCode: "GKVM-5ZE1-9Y41-B3PK-CSME-CJP1-6X4H-0HT8",
    login,
  });
  if (!keys) throw new Error("expected the code to work");
  const { wrappingKey } = await derivePasswordKeys(login);
  const accountKey = await unwrapAccountKey(keys.wrappedKey, wrappingKey);
  expect((await deriveFieldKey(accountKey, "notes")).toHex()).toBe(
    "ce2018d23b387d61192032098af64893a0f936dbac4d107c9d68b4e97928d143",
  );
});
