import { $ } from "bun";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const ADMIN_PASSWORD = "correct horse battery";

const testDir = mkdtempSync(path.join(tmpdir(), "starling-"));
const executable = path.join(testDir, "starling");

beforeAll(async () => {
  await $`${process.execPath} build.ts --outfile ${executable}`
    .cwd(path.dirname(import.meta.dir))
    .quiet();
}, 60_000);
afterAll(() => rmSync(testDir, { recursive: true }));

/** Runs `starling serve` in a new folder, with only these environment variables. */
function serveApp(env: Record<string, string>) {
  const server = Bun.spawn([executable, "serve"], {
    cwd: mkdtempSync(path.join(testDir, "app-")),
    env,
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    async waitUntilRunning(): Promise<void> {
      let output = "";
      for await (const text of server.stdout.pipeThrough(new TextDecoderStream())) {
        output += text;
        if (output.includes("running at")) return;
      }
      throw new Error(await new Response(server.stderr).text());
    },
    /** For a server that can't start. */
    async waitForFailure() {
      const error = await new Response(server.stderr).text();
      return { exitCode: await server.exited, error };
    },
    async [Symbol.asyncDispose]() {
      server.kill();
      await server.exited;
    },
  };
}

function findFreePort(): number {
  const server = Bun.serve({ port: 0, fetch: () => new Response() });
  const { port } = server;
  server.stop(true);
  if (port === undefined) throw new Error("The server has no port");
  return port;
}

test("serve runs a server with the environment's settings", async () => {
  const port = findFreePort();
  await using app = serveApp({ ADMIN_PASSWORD, PORT: String(port) });
  await app.waitUntilRunning();

  const response = await fetch(`http://localhost:${port}/api/admin/session`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: ADMIN_PASSWORD }),
  });
  expect(response.ok).toBe(true);
});

test("serve says which setting is missing", async () => {
  await using app = serveApp({});
  const { exitCode, error } = await app.waitForFailure();
  expect(exitCode).toBe(1);
  expect(error).toContain("ADMIN_PASSWORD");
});

test("a second app can't take a port in use", async () => {
  const env = { ADMIN_PASSWORD, PORT: String(findFreePort()) };
  await using first = serveApp(env);
  await first.waitUntilRunning();

  // On Linux, two servers can share a port, and each would get some of the requests.
  await using second = serveApp(env);
  const { exitCode, error } = await second.waitForFailure();
  expect(exitCode).toBe(1);
  expect(error).toContain(`port ${env.PORT} in use`);
});
