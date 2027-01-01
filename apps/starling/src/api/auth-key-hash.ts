import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

// scrypt's defaults in Node. An `authKey` is made from a password by 600,000 rounds of PBKDF2
// already, so guessing passwords from a leaked hash costs those too.

const SALT_BYTES = 16;
const HASH_BYTES = 32;

/** Returns `<salt>.<hash>`. */
export async function hashAuthKey(authKey: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const hash = await derive(authKey, salt);
  return `${salt.toString("base64url")}.${hash.toString("base64url")}`;
}

export async function verifyAuthKey(
  authKey: string,
  authKeyHash: string,
): Promise<boolean> {
  const [salt = "", hash = ""] = authKeyHash.split(".");
  const derived = await derive(authKey, Buffer.from(salt, "base64url"));
  const expected = Buffer.from(hash, "base64url");
  return (
    derived.length === expected.length && timingSafeEqual(derived, expected)
  );
}

function derive(authKey: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(authKey, salt, HASH_BYTES, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}
