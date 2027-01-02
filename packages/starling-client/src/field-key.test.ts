import { expect, test } from "bun:test";
import { deriveFieldKey } from "./field-key";

const accountKey = new Uint8Array(32).fill(1).toBase64();

// Every private field is encrypted with a key derived this way. If this fails, they are all
// unreadable: fix the code, not the value.
test("a known account key and database name give a known field key", () => {
  expect(deriveFieldKey(accountKey, "notes")).toBe(
    "FmixIWF8jBw0grDvGoTWqnvaqLxrFrEFGNnqHJDeUo4=",
  );
});
