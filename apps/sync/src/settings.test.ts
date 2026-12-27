import { expect, test } from "bun:test";
import { parseSettings, type Settings } from "./settings";

const ADMIN_PASSWORD = "correct horse battery";

test("only the admin password is required, and a blank setting isn't set", () => {
  const defaults: Settings = {
    ADMIN_PASSWORD,
    PORT: 3000,
    TRUST_PROXY: null,
    ALLOWED_ORIGINS: "*",
  };
  expect(parseSettings({ ADMIN_PASSWORD })).toEqual(defaults);
  expect(
    parseSettings({ ADMIN_PASSWORD, TRUST_PROXY: "", ALLOWED_ORIGINS: "" }),
  ).toEqual(defaults);
});

test("every invalid setting is reported at once, without the password", () => {
  const parse = () =>
    parseSettings({
      ADMIN_PASSWORD: "hunter2",
      TRUST_PROXY: "yes",
      ALLOWED_ORIGINS: "example.com",
    });
  expect(parse).toThrow(/ADMIN_PASSWORD.*\n.*TRUST_PROXY.*\n.*ALLOWED_ORIGINS/);
  expect(parse).not.toThrow("hunter2");
  expect(() => parseSettings({ ADMIN_PASSWORD: "" })).toThrow("ADMIN_PASSWORD");
});

test("TRUST_PROXY names the header to trust", () => {
  const trustProxyFor = (value: string) =>
    parseSettings({ ADMIN_PASSWORD, TRUST_PROXY: value }).TRUST_PROXY;
  expect(trustProxyFor("false")).toBe(null);
  expect(trustProxyFor("true")).toBe("x-forwarded-for");
  expect(trustProxyFor("Fly-Client-IP")).toBe("Fly-Client-IP");
});

test("PORT is a port number", () => {
  const portFor = (value: string) =>
    parseSettings({ ADMIN_PASSWORD, PORT: value }).PORT;
  expect(portFor("3001")).toBe(3001);
  for (const value of ["0", "65536", "-1", "80.5", "http"]) {
    expect(() => portFor(value)).toThrow("PORT");
  }
});

test("ALLOWED_ORIGINS is * or a comma-separated list", () => {
  const originsFor = (value: string) =>
    parseSettings({ ADMIN_PASSWORD, ALLOWED_ORIGINS: value }).ALLOWED_ORIGINS;
  expect(originsFor("*")).toBe("*");
  expect(
    originsFor(
      "https://app.example.com, http://localhost:3001,capacitor://localhost",
    ),
  ).toEqual([
    "https://app.example.com",
    "http://localhost:3001",
    "capacitor://localhost",
  ]);

  // None of these could ever match.
  for (const value of [
    "https://app.example.com/",
    "https://app.example.com/path",
    "https://App.example.com",
    "https://app.example.com:443",
    "https://*.example.com",
    "app.example.com",
    "localhost:3001",
    "https://app.example.com,",
    "https://app.example.com,*",
  ]) {
    expect(() => originsFor(value)).toThrow("ALLOWED_ORIGINS");
  }
});
