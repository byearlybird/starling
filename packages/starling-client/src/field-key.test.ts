import { expect, test } from "bun:test";
import { deriveFieldKey } from "./field-key";

const accountKey = new Uint8Array(32).fill(1).toBase64();

// If this fails, every private field stored so far is unreadable. Fix the code, not the value.
test("derives the same key as the first version", () => {
  expect(deriveFieldKey(accountKey, "notes")).toBe(
    "FmixIWF8jBw0grDvGoTWqnvaqLxrFrEFGNnqHJDeUo4=",
  );
});
