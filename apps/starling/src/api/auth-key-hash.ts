import { randomBytes, scrypt } from "node:crypto";
import { secretsMatch } from "./admin-session";

// scrypt's defaults in Node. An `authKey` is made from a password by 600,000 rounds of PBKDF2
// already, so guessing passwords from a leaked hash costs those too.

const SALT_BYTES = 16;
const HASH_BYTES = 32;

/** Returns `<salt>.<hash>`, each in hex. */
export async function hashAuthKey(authKey: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const hash = await derive(authKey, salt);
  return `${salt.toHex()}.${hash.toHex()}`;
}

export async function verifyAuthKey(
  authKey: string,
  authKeyHash: string,
): Promise<boolean> {
  const [salt = "", hash = ""] = authKeyHash.split(".");
  const derived = await derive(authKey, Uint8Array.fromHex(salt));
  return secretsMatch(derived.toHex(), hash);
}

function derive(authKey: string, salt: Uint8Array): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    scrypt(authKey, salt, HASH_BYTES, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}
