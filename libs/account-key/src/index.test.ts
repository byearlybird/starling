import { expect, test } from "bun:test";
import {
  createAccountKey,
  deriveFieldKey,
  derivePasswordKeys,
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
