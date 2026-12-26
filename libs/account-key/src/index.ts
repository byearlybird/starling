// Keeps the password, and so the user's data, from the server. The password is split into two keys
// that say nothing of each other: the server gets one to check at sign-in, and the other unwraps the
// account key, which the server stores only wrapped.
//
// The server stores a second copy, wrapped by a recovery code that only the user has. With it they
// can set a new password and keep their data.
//
// Changing any constant or label below locks every existing account out of its data.

export const MIN_PASSWORD_LENGTH = 12;

/** OWASP's recommendation for PBKDF2-HMAC-SHA256. */
const PBKDF2_ITERATIONS = 600_000;
const KEY_BYTES = 32;
const IV_BYTES = 12;
const RECOVERY_CODE_LENGTH = 32;
/** Crockford's base 32, which leaves out I, L, O and U, as they are easy to misread. */
const RECOVERY_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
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
  keys: { authKey: string; wrappedKey: string; recoveryWrappedKey: string };
  /** Show it to the user to save, and never send it anywhere. It can't be shown again. */
  recoveryCode: string;
  accountKey: CryptoKey;
};

/**
 * For signing up. Throws if the password is shorter than `MIN_PASSWORD_LENGTH`, which the server
 * can't check, as it never sees the password.
 */
export async function createAccountKey(login: Login): Promise<NewAccount> {
  checkPasswordLength(login.password);
  const recoveryCode = createRecoveryCode();
  const secret = crypto.getRandomValues(new Uint8Array(KEY_BYTES));

  return {
    keys: {
      ...(await wrapForLogin(secret, login)),
      recoveryWrappedKey: await wrap(
        secret,
        await deriveRecoveryKey(recoveryCode),
      ),
    },
    recoveryCode,
    accountKey: await importSecret(secret),
  };
}

/**
 * For setting a new password with the recovery code, which stays good for next time. Returns null if
 * the code is wrong, and throws if the password is too short.
 */
export async function recoverAccountKey({
  recoveryWrappedKey,
  recoveryCode,
  login,
}: {
  recoveryWrappedKey: string;
  recoveryCode: string;
  login: Login;
}): Promise<{ authKey: string; wrappedKey: string } | null> {
  checkPasswordLength(login.password);
  const recoveryKey = await deriveRecoveryKey(recoveryCode);
  let secret: ArrayBuffer;
  try {
    secret = await unwrap(recoveryWrappedKey, recoveryKey);
  } catch {
    return null;
  }
  return wrapForLogin(secret, login);
}

/**
 * For changing the email or password of a user who knows their password. A new email needs new keys
 * too, as it's part of how they're made. Sign in with the current login for the `wrappedKey`, and
 * pass the new one, whole, as `login`. The account key and recovery code stay the same. Throws if
 * the new password is too short.
 */
export async function rewrapAccountKey({
  wrappedKey,
  wrappingKey,
  login,
}: {
  wrappedKey: string;
  wrappingKey: CryptoKey;
  login: Login;
}): Promise<{ authKey: string; wrappedKey: string }> {
  checkPasswordLength(login.password);
  return wrapForLogin(await unwrap(wrappedKey, wrappingKey), login);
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

/** 160 random bits, in groups of four characters. */
function createRecoveryCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(RECOVERY_CODE_LENGTH));
  // Each character is as likely as any other, as 256 is a multiple of the alphabet's 32.
  const characters = [...bytes]
    .map((byte) => RECOVERY_ALPHABET.charAt(byte % RECOVERY_ALPHABET.length))
    .join("");
  return characters.replace(/.{4}(?=.)/g, "$&-");
}

/** Forgives how the code was typed. It's random, so it needs none of the stretching a password does. */
async function deriveRecoveryKey(recoveryCode: string): Promise<CryptoKey> {
  const characters = recoveryCode
    .toUpperCase()
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1")
    .replace(/[^0-9A-Z]/g, "");
  const secret = await importSecret(encode(characters));
  return deriveWrappingKey(secret, "sync-recovery");
}

/** What the server stores for a login. */
async function wrapForLogin(
  secret: BufferSource,
  login: Login,
): Promise<{ authKey: string; wrappedKey: string }> {
  const { authKey, wrappingKey } = await derivePasswordKeys(login);
  return { authKey, wrappedKey: await wrap(secret, wrappingKey) };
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
