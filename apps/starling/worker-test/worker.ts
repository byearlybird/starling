// Runs Starling in Cloudflare's own runtime, as `bun test` runs its API in Bun. Checks only what
// differs between the two: the database, StarlingDB's WebAssembly, hashing, and serving the dashboard.
import { openMemory, sync, type SyncReply } from "@byearlybird/starling-db";
import type { Session, UserDetails } from "@starling/contract";
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const ADMIN_PASSWORD = "correct horse battery";
const ada = { email: "ada@example.com", authKey: "a".repeat(43) };

test("users, their data and the dashboard work, and outlast a restart", async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), "starling-worker-"));
  try {
    const first = await startStarling(dataDir);
    const signUp = await first.call("POST", "/api/auth/sign-up", {
      body: {
        ...ada,
        wrappedKey: "w".repeat(80),
        recoveryWrappedKey: "r".repeat(80),
      },
    });
    expect(signUp.status).toBe(201);
    const { user, token } = (await signUp.json()) as Session;
    const phone = await openMemory();
    // Enough to fill many chunks.
    for (let i = 0; i < 2000; i++) {
      phone.insert("notes", String(i), { text: `note ${i}` });
    }
    await sync(phone, (request) => first.sync(token, request));
    await first.stop();

    const second = await startStarling(dataDir);
    const signIn = await second.call("POST", "/api/auth/sign-in", {
      body: ada,
    });
    const session = (await signIn.json()) as Session;
    expect(session.user).toEqual(user);
    const tablet = await openMemory();
    await sync(tablet, (request) => second.sync(session.token, request));
    expect(tablet.root()).toBe(phone.root());

    const admin = await second.call("POST", "/api/admin/session", {
      body: { password: ADMIN_PASSWORD },
    });
    const cookie = admin.headers.get("set-cookie")?.split(";")[0] ?? "";
    const userPath = `/api/admin/users/${user.id}`;
    const details = await second.call("GET", userPath, { headers: { cookie } });
    expect(((await details.json()) as UserDetails).databases).toMatchObject([
      { name: "notes" },
    ]);
    await second.call("DELETE", userPath, { headers: { cookie } });
    const refused = await second.call("POST", "/api/auth/sign-in", {
      body: ada,
    });
    expect(refused.status).toBe(401);

    const page = await second.call("GET", `/admin/users/${user.id}`);
    expect(page.headers.get("content-type")).toContain("text/html");
    const script = /src="([^"]+)"/.exec(await page.text())?.[1] ?? "";
    const scriptReply = await second.call("GET", script);
    expect(scriptReply.headers.get("content-type")).toContain("javascript");
    expect((await second.call("GET", "/elsewhere")).status).toBe(404);
    await second.stop();
  } finally {
    rmSync(dataDir, { recursive: true });
  }
}, 120_000);

async function startStarling(dataDir: string) {
  const port = await findFreePort();
  const wrangler = Bun.spawn(
    [
      path.join(import.meta.dir, "../../../node_modules/.bin/wrangler"),
      "dev",
      `--port=${port}`,
      `--persist-to=${dataDir}`,
      `--var=ADMIN_PASSWORD:${ADMIN_PASSWORD}`,
      "--show-interactive-dev-session=false",
    ],
    {
      cwd: path.join(import.meta.dir, ".."),
      env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
      stdout: "pipe",
      stderr: "inherit",
    },
  );
  await untilReady(wrangler.stdout);

  const call = (
    method: string,
    url: string,
    options: { body?: unknown; headers?: Record<string, string> } = {},
  ) =>
    fetch(new URL(url, `http://localhost:${port}`), {
      method,
      headers: { "content-type": "application/json", ...options.headers },
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  return {
    call,
    async sync(token: string, body: unknown): Promise<SyncReply> {
      const response = await call("POST", "/api/databases/notes/sync", {
        headers: { authorization: `Bearer ${token}` },
        body,
      });
      expect(response.status).toBe(200);
      return (await response.json()) as SyncReply;
    },
    async stop() {
      wrangler.kill();
      await wrangler.exited;
      // So that the next one can't be this one, still running.
      await expect(call("GET", "/admin")).rejects.toThrow();
    },
  };
}

async function untilReady(output: ReadableStream<Uint8Array>): Promise<void> {
  let text = "";
  const decoder = new TextDecoder();
  for await (const bytes of output) {
    text += decoder.decode(bytes);
    if (text.includes("Ready on")) return;
  }
  throw new Error(`Wrangler stopped before it was ready:\n${text}`);
}

async function findFreePort(): Promise<number> {
  const server = Bun.serve({ port: 0, fetch: () => new Response() });
  const { port } = server;
  await server.stop(true);
  if (port === undefined) throw new Error("No port is free");
  return port;
}
