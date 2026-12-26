import { serve } from "bun";
import index from "./index.html";

// `bun dev:demo` passes --hot. Deploy with `bun start:demo`.
const isDevelopment =
  process.env.NODE_ENV !== "production" &&
  process.execArgv.some((flag) => flag === "--hot" || flag === "--watch");

checkSyncUrl();

const worker = await bundleWorker();

// Only serves the page and its worker. They call Sync themselves, from the browser.
const server = serve({
  port: process.env.PORT || 3001,
  routes: {
    "/*": index,
    // Bundled again in development, so reloading the page picks up a change.
    "/workers/database.worker.js": async () =>
      new Response(isDevelopment ? await bundleWorker() : worker),
    // StarlingDB loads this from beside the worker.
    "/workers/starlingdb_bg.wasm": new Response(
      Bun.file(
        Bun.fileURLToPath(
          import.meta.resolve("@starlingdb/core/starlingdb_bg.wasm"),
        ),
      ),
    ),
  },
  development: isDevelopment && { hmr: true, console: true },
});

console.log(`🚀 Demo running at ${server.url}`);

/** Without this, a bad URL would only show in the browser. */
function checkSyncUrl(): void {
  const url = process.env.BUN_PUBLIC_SYNC_URL;
  if (!url || !/^https?:\/\//.test(url) || !URL.canParse(url)) {
    throw new Error(
      "Set BUN_PUBLIC_SYNC_URL to Sync's public address, such as https://sync.example.com",
    );
  }
}

/** Bun doesn't bundle a worker from the page's `new Worker(…)`, so it's built apart from the page. */
async function bundleWorker(): Promise<Blob> {
  const { outputs } = await Bun.build({
    entrypoints: [`${import.meta.dir}/database.worker.ts`],
    minify: !isDevelopment,
  });
  const [output] = outputs;
  if (!output) throw new Error("Bundling the worker made no file");
  return output;
}
