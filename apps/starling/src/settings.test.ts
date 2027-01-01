import { expect, test } from "vite-plus/test";
import { readSettings, type Settings } from "./settings";

const ADMIN_PASSWORD = "correct horse battery";

test("only the admin password is required, and a blank setting isn't set", () => {
  const defaults: Settings = {
    adminPassword: ADMIN_PASSWORD,
    allowedOrigins: "*",
    dashboardName: "Starling",
  };
  expect(readSettings({ ADMIN_PASSWORD })).toEqual(defaults);
  expect(
    readSettings({
      ADMIN_PASSWORD,
      ALLOWED_ORIGINS: "",
      DASHBOARD_NAME: "",
    }),
  ).toEqual(defaults);
});

test("every invalid setting is reported at once, without the password", () => {
  const parse = () =>
    readSettings({
      ADMIN_PASSWORD: "hunter2",
      ALLOWED_ORIGINS: "example.com",
    });
  expect(parse).toThrow(/ADMIN_PASSWORD.*\n.*ALLOWED_ORIGINS/);
  expect(parse).not.toThrow("hunter2");
  expect(() => readSettings({ ADMIN_PASSWORD: "" })).toThrow("ADMIN_PASSWORD");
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
