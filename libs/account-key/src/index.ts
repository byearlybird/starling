// Keeps the password, and so the user's data, from the server. The password is split into two keys
// that say nothing of each other: the server gets one to check at sign-in, and the other unwraps the
// account key, which the server stores only wrapped.
//
// Changing any constant or label below locks every existing account out of its data.

export const MIN_PASSWORD_LENGTH = 12;

/** OWASP's recommendation for PBKDF2-HMAC-SHA256. */
const PBKDF2_ITERATIONS = 600_000;
const KEY_BYTES = 32;
const IV_BYTES = 12;
const BASE64URL = { alphabet: "base64url", omitPadding: true } as const;

export type Login = { email: string; password: string };

type PasswordKeys = {
  /** Sent to the server in the password's place. */
  authKey: string;
  /** Never leaves the device. */
  wrappingKey: CryptoKey;
};

export type NewAccount = {
  /** For the server to store. It gives back the `wrappedKey` at sign-in. */
  keys: { authKey: string; wrappedKey: string };
  accountKey: CryptoKey;
};

/**
 * For signing up. Throws if the password is shorter than `MIN_PASSWORD_LENGTH`, which the server
 * can't check, as it never sees the password.
 */
export async function createAccountKey(login: Login): Promise<NewAccount> {
  checkPasswordLength(login.password);
  const { authKey, wrappingKey } = await derivePasswordKeys(login);
  const secret = crypto.getRandomValues(new Uint8Array(KEY_BYTES));

  return {
    keys: { authKey, wrappedKey: await wrap(secret, wrappingKey) },
    accountKey: await importSecret(secret),
  };
}

/** For signing in: send the `authKey`, then pass the `wrappingKey` to `unwrapAccountKey`. */
export async function derivePasswordKeys({
  email,
  password,
}: Login): Promise<PasswordKeys> {
  const material = await crypto.subtle.importKey(
    "raw",
    encode(password.normalize("NFC")),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  // The email is a salt that a new device knows before it signs in. The server ignores case too.
  const salt = encode(`sync-password:${email.trim().toLowerCase()}`);
  const stretched = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", iterations: PBKDF2_ITERATIONS, salt },
    material,
    KEY_BYTES * 8,
  );
  const secret = await importSecret(stretched);

  const authBytes = await deriveBytes(secret, "sync-auth");
  return {
    authKey: authBytes.toBase64(BASE64URL),
    wrappingKey: await deriveWrappingKey(secret, "sync-wrapping"),
  };
}

/** Rejects if another password wrapped the key, or it was altered since. */
export async function unwrapAccountKey(
  wrappedKey: string,
  wrappingKey: CryptoKey,
): Promise<CryptoKey> {
  return importSecret(await unwrap(wrappedKey, wrappingKey));
}

/**
 * 32 bytes for an app to encrypt its fields with, the same on each of the user's devices. Each app
 * passes a name of its own, and so gets a key of its own.
 */
export function deriveFieldKey(
  accountKey: CryptoKey,
  app: string,
): Promise<Uint8Array<ArrayBuffer>> {
  return deriveBytes(accountKey, `sync-fields:${app}`);
}

function checkPasswordLength(password: string): void {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new RangeError(
      `Expected a password of at least ${MIN_PASSWORD_LENGTH} characters`,
    );
  }
}

async function wrap(
  secret: BufferSource,
  wrappingKey: CryptoKey,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    wrappingKey,
    secret,
  );
  const wrapped = new Uint8Array([...iv, ...new Uint8Array(ciphertext)]);
  return wrapped.toBase64(BASE64URL);
}

function unwrap(
  wrappedKey: string,
  wrappingKey: CryptoKey,
): Promise<ArrayBuffer> {
  const wrapped = Uint8Array.fromBase64(wrappedKey, BASE64URL);
  return crypto.subtle.decrypt(
    { name: "AES-GCM", iv: wrapped.subarray(0, IV_BYTES) },
    wrappingKey,
    wrapped.subarray(IV_BYTES),
  );
}

async function deriveWrappingKey(
  secret: CryptoKey,
  label: string,
): Promise<CryptoKey> {
  const bytes = await deriveBytes(secret, label);
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

function importSecret(secret: BufferSource): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
}

async function deriveBytes(
  secret: CryptoKey,
  label: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const bits = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new Uint8Array(),
      info: encode(label),
    },
    secret,
    KEY_BYTES * 8,
  );
  return new Uint8Array(bits);
}

function encode(text: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(text);
}
