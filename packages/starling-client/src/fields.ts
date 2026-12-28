import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import {
  bytesToUtf8,
  managedNonce,
  utf8ToBytes,
} from "@noble/ciphers/utils.js";

// For use in a database's worker, where queries and mutators are synchronous. Web Crypto isn't, hence
// the dependency.

const BASE64URL = { alphabet: "base64url", omitPadding: true } as const;

type Field = {
  /** The `fieldKey` of an account's target. In base64, as StarlingDB passes only plain data to its worker. */
  fieldKey: string;
  /** Names the record and field the text is in, so Starling can't pass it off as another's. */
  place: string;
};

/** Encrypts one field's text, to store in its place. Decrypt it with the same `field`. */
export function encryptText(text: string, field: Field): string {
  return cipherFor(field).encrypt(utf8ToBytes(text)).toBase64(BASE64URL);
}

/** Throws unless `encryptText` made it, for the same field. */
export function decryptText(ciphertext: string, field: Field): string {
  const bytes = Uint8Array.fromBase64(ciphertext, BASE64URL);
  return bytesToUtf8(cipherFor(field).decrypt(bytes));
}

function cipherFor({ fieldKey, place }: Field) {
  const key = Uint8Array.fromBase64(fieldKey);
  return managedNonce(xchacha20poly1305)(key, utf8ToBytes(place));
}
