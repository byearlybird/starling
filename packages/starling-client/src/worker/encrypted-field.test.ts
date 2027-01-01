import { expect, test } from "vite-plus/test";
import { decryptField, encryptField } from "./encrypted-field";

const fieldKey = new Uint8Array(32).fill(1).toBase64();
const place = { collection: "todos", id: "1", field: "title" };

test("reads back what it encrypted, whatever the value", () => {
  for (const value of ["", "Grüße 👋", 0, false, null, { tags: ["a"] }]) {
    const stored = encryptField(value, fieldKey, place);
    expect(decryptField(stored, fieldKey, place)).toEqual(value);
  }
});

test("the same value encrypts differently each time, so the server can't match values", () => {
  expect(encryptField("Call Grace", fieldKey, place)).not.toBe(
    encryptField("Call Grace", fieldKey, place),
  );
});
