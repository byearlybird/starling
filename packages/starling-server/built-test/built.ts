// Run by `bun run test:built`, after `build`: installs the package that would be published in an app
// outside this repository, which can't lean on anything that's only here.
import { $, type Subprocess } from "bun";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const APP = `
import { createStarling } from "@byearlybird/starling-server";

const starling = createStarling({
  dataDir: "data",
  adminPassword: "correct horse battery",
  dashboardName: "Acme",
  basePath: "/backend",
});
const server = Bun.serve({
  port: 0,
  routes: {
    "/*": new Response("the app"),
    "/backend/*": starling.handle,
  },
});
console.log(server.url.href);
`;

const appDir = mkdtempSync(path.join(tmpdir(), "starling-app-"));
let server: Subprocess<"ignore", "pipe", "inherit">;
let url: string;

beforeAll(async () => {
  const tarball = path.join(appDir, "starling-server.tgz");
  await $`bun pm pack --quiet --filename ${tarball}`.cwd(
    path.join(import.meta.dir, "../dist"),
  );
  await Bun.write(path.join(appDir, "package.json"), '{ "type": "module" }');
  await Bun.write(path.join(appDir, "index.ts"), APP);
  await $`bun add ${tarball}`.cwd(appDir).quiet();

  server = Bun.spawn(["bun", "index.ts"], { cwd: appDir, stdout: "pipe" });
  const { value } = await server.stdout.getReader().read();
  url = new TextDecoder().decode(value).trim();
}, 60_000);

afterAll(async () => {
  server.kill();
  await server.exited;
  rmSync(appDir, { recursive: true });
});

test("the dashboard's pages load, with every file they name", async () => {
  const resetPage = await fetch(new URL("/backend/auth/reset", url));
  expect(resetPage.headers.get("content-type")).toStartWith("text/html");
  const page = await fetch(new URL("/backend/admin/users/some-id", url));
  expect(page.headers.get("content-type")).toStartWith("text/html");

  const html = await page.text();
  // As a browser does, which is what lets a page at any depth find them.
  const [, base = ""] = /<base href="([^"]+)"/.exec(html) ?? [];
  const files = [
    ...html.matchAll(/<(?:script|link)[^>]+(?:src|href)="([^"]+)"/g),
  ];
  const types = await Promise.all(
    files.map(async ([, file = ""]) => {
      const response = await fetch(new URL(file, new URL(base, page.url)));
      return response.headers.get("content-type")?.split(";")[0];
    }),
  );
  expect(types.sort()).toEqual(["text/css", "text/javascript"]);
});

test("the API answers beside the app's own routes", async () => {
  const api = await fetch(new URL("/backend/admin/api/dashboard-name", url));
  expect(await api.json()).toEqual({ name: "Acme" });
  const app = await fetch(new URL("/", url));
  expect(await app.text()).toBe("the app");
});
