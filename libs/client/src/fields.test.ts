import { expect, test } from "bun:test";
import { decryptText, encryptText } from "./fields";

const field = {
  fieldKey: new Uint8Array(32).fill(1).toBase64(),
  place: "todos/1/title",
};

test("reads back what it encrypted, whatever the text", () => {
  for (const text of ["", "Call Grace", "Grüße 👋"]) {
    expect(decryptText(encryptText(text, field), field)).toBe(text);
  }
});

test("the same text encrypts differently each time, so the server can't match values", () => {
  expect(encryptText("Call Grace", field)).not.toBe(
    encryptText("Call Grace", field),
  );
});

test("refuses text from another field, with another key, or never encrypted", () => {
  const ciphertext = encryptText("Call Grace", field);
  const otherKey = new Uint8Array(32).fill(2).toBase64();

  expect(() =>
    decryptText(ciphertext, { ...field, place: "todos/2/title" }),
  ).toThrow();
  expect(() =>
    decryptText(ciphertext, { ...field, fieldKey: otherKey }),
  ).toThrow();
  expect(() => decryptText("written by the server", field)).toThrow();
});
