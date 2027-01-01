import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import {
  bytesToUtf8,
  managedNonce,
  utf8ToBytes,
} from "@noble/ciphers/utils.js";
import type { Json } from "@byearlybird/starling-db";

// The stored form of a private field. Changing it makes everything already encrypted unreadable.
//
// Queries and mutators are synchronous. Web Crypto isn't, hence the dependency.

const BASE64URL = { alphabet: "base64url", omitPadding: true } as const;

/**
 * A value is bound to its place, so the server can't pass it off as another's. The database isn't
 * part of it, as each has its own key.
 */
export type Place = { collection: string; id: string; field: string };

/** `fieldKey` is in base64, as only plain data crosses to the worker. */
export function encryptField(
  value: Json,
  fieldKey: string,
  place: Place,
): string {
  const bytes = utf8ToBytes(JSON.stringify(value));
  return cipherFor(fieldKey, place).encrypt(bytes).toBase64(BASE64URL);
}

/** Throws unless `encryptField` made it, with the same key and for the same place. */
export function decryptField(
  stored: Json,
  fieldKey: string,
  place: Place,
): Json {
  if (typeof stored !== "string")
    throw new Error(`${place.collection}.${place.field} is not encrypted`);
  const bytes = Uint8Array.fromBase64(stored, BASE64URL);
  return JSON.parse(bytesToUtf8(cipherFor(fieldKey, place).decrypt(bytes)));
}

function cipherFor(fieldKey: string, { collection, id, field }: Place) {
  const key = Uint8Array.fromBase64(fieldKey);
  const boundTo = utf8ToBytes(JSON.stringify([collection, id, field]));
  return managedNonce(xchacha20poly1305)(key, boundTo);
}
