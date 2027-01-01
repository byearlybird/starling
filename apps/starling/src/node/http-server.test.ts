import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, onTestFinished, test } from "vite-plus/test";
import { readSettings } from "../settings";
import { TEST_ENV } from "../test-env";
import { createHttpServer } from "./http-server";
import { openStarling } from "./starling";

function createDirectory(): string {
  const directory = mkdtempSync(path.join(tmpdir(), "starling-"));
  onTestFinished(() => rmSync(directory, { recursive: true }));
  return directory;
}

async function listen(data: string, dashboard: string): Promise<string> {
  const { answer } = openStarling(readSettings(TEST_ENV), data);
  const server = createHttpServer(answer, dashboard).listen(0);
  onTestFinished(() => void server.close());
  await once(server, "listening");
  return `http://localhost:${(server.address() as AddressInfo).port}`;
}

test("users, and the admin's session, outlast a restart", async () => {
  const data = createDirectory();
  const dashboard = createDirectory();
  const before = await listen(data, dashboard);
  const post = (route: string, body: unknown) =>
    fetch(`${before}${route}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const signUp = await post("/api/auth/sign-up", {
    email: "ada@example.com",
    authKey: "a".repeat(43),
    wrappedKey: "w".repeat(80),
    recoveryWrappedKey: "r".repeat(80),
  });
  const { user } = await signUp.json<{ user: unknown }>();
  const signIn = await post("/api/admin/session", {
    password: TEST_ENV.ADMIN_PASSWORD,
  });
  const cookie = signIn.headers.getSetCookie()[0]?.split(";")[0] ?? "";

  const after = await listen(data, dashboard);
  const users = await fetch(`${after}/api/admin/users`, {
    headers: { cookie },
  });
  expect(await users.json()).toEqual({ users: [user] });
});

test("the dashboard is every page that isn't one of its files, or the API", async () => {
  const dashboard = createDirectory();
  writeFileSync(path.join(dashboard, "index.html"), "the dashboard");
  mkdirSync(path.join(dashboard, "assets"));
  writeFileSync(path.join(dashboard, "assets", "app.js"), "the script");
  const url = await listen(createDirectory(), dashboard);

  const script = await fetch(`${url}/assets/app.js`);
  expect(script.headers.get("content-type")).toBe("text/javascript");
  expect(await script.text()).toBe("the script");
  for (const page of ["/admin/users/x", "//elsewhere.example/assets/app.js"]) {
    expect(await (await fetch(url + page)).text()).toBe("the dashboard");
  }
  expect((await fetch(`${url}/api/nope`)).status).toBe(404);
});
