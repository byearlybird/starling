import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { utf8ToBytes } from "@noble/hashes/utils.js";

const KEY_BYTES = 32;

/**
 * Each database has its own key, so that one can be shared without giving away the account key or
 * the others. Derived, not random, so that the user's devices agree on it offline. Both keys are in
 * base64.
 *
 * Changing this makes everything already encrypted unreadable.
 *
 * Opening a database is synchronous. Web Crypto isn't, hence the dependency.
 */
export function deriveFieldKey(
  accountKey: string,
  databaseName: string,
): string {
  const label = utf8ToBytes(`sync-database:${databaseName}`);
  return hkdf(
    sha256,
    Uint8Array.fromBase64(accountKey),
    undefined,
    label,
    KEY_BYTES,
  ).toBase64();
}
