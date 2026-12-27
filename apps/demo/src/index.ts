import { serve } from "bun";
import { createStarlingServer } from "@sync/server";
import index from "./index.html";
import { readSettings } from "./settings";

// `bun dev` passes --hot. Deploy with `bun start`.
const isDevelopment =
  process.env.NODE_ENV !== "production" &&
  process.execArgv.some((flag) => flag === "--hot" || flag === "--watch");

// Sync, in this same server: the API under /api and its dashboard under /admin.
const starling = createStarlingServer({
  ...readSettings(process.env),
  dataDir: "data",
  secureCookie: !isDevelopment,
});

const worker = await bundleWorker();

const server = serve({
  port: process.env.PORT || 3000,
  routes: {
    "/*": index,
    ...starling.routes,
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
  // Otherwise, on Linux, a second server on this port would start and take some of its requests.
  reusePort: false,
});

console.log(`🚀 Demo running at ${server.url}`);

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
