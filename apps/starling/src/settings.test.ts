import { expect, test } from "bun:test";
import { readSettings, type Settings } from "./settings";

const ADMIN_PASSWORD = "correct horse battery";

test("only the admin password is required, and a blank setting isn't set", () => {
  const defaults: Settings = {
    adminPassword: ADMIN_PASSWORD,
    trustProxy: null,
    allowedOrigins: "*",
    dashboardName: "Starling",
    backup: null,
  };
  expect(readSettings({ ADMIN_PASSWORD })).toEqual(defaults);
  expect(
    readSettings({
      ADMIN_PASSWORD,
      TRUST_PROXY: "",
      ALLOWED_ORIGINS: "",
      DASHBOARD_NAME: "",
      BACKUP_BUCKET: "",
    }),
  ).toEqual(defaults);
});

test("every invalid setting is reported at once, without the password", () => {
  const parse = () =>
    readSettings({
      ADMIN_PASSWORD: "hunter2",
      TRUST_PROXY: "yes",
      ALLOWED_ORIGINS: "example.com",
    });
  expect(parse).toThrow(/ADMIN_PASSWORD.*\n.*TRUST_PROXY.*\n.*ALLOWED_ORIGINS/);
  expect(parse).not.toThrow("hunter2");
  expect(() => readSettings({ ADMIN_PASSWORD: "" })).toThrow("ADMIN_PASSWORD");
});

test("TRUST_PROXY names the header to trust", () => {
  const trustProxyFor = (value: string) =>
    readSettings({ ADMIN_PASSWORD, TRUST_PROXY: value }).trustProxy;
  expect(trustProxyFor("false")).toBe(null);
  expect(trustProxyFor("true")).toBe("x-forwarded-for");
  expect(trustProxyFor("Fly-Client-IP")).toBe("Fly-Client-IP");
});

test("ALLOWED_ORIGINS is * or a comma-separated list", () => {
  const originsFor = (value: string) =>
    readSettings({ ADMIN_PASSWORD, ALLOWED_ORIGINS: value }).allowedOrigins;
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

test("backups need all of their settings but the region", () => {
  const backup = {
    BACKUP_BUCKET: "backups",
    BACKUP_ENDPOINT: "https://storage.example.com",
    BACKUP_ACCESS_KEY_ID: "id",
    BACKUP_SECRET_ACCESS_KEY: "secret",
  };
  expect(readSettings({ ADMIN_PASSWORD, ...backup }).backup).toEqual({
    bucket: "backups",
    endpoint: "https://storage.example.com",
    region: "auto",
    accessKeyId: "id",
    secretAccessKey: "secret",
  });
  for (const name of Object.keys(backup)) {
    expect(() =>
      readSettings({ ADMIN_PASSWORD, ...backup, [name]: "" }),
    ).toThrow(name);
  }
});
