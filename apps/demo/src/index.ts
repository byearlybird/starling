import { serve } from "bun";
import index from "./index.html";

// `bun dev` passes --hot. Deploy with `bun start:demo`.
const isDevelopment =
  process.env.NODE_ENV !== "production" &&
  process.execArgv.some((flag) => flag === "--hot" || flag === "--watch");

checkStarlingUrl();

const workerFiles = await bundleWorker();

// Only serves the page and its worker, which call Starling themselves, from the browser.
const server = serve({
  port: process.env.PORT || 3001,
  routes: {
    "/*": index,
    "/workers/:name": async ({ params }) => {
      // Bundled again in development, so reloading the page picks up a change.
      const files = isDevelopment ? await bundleWorker() : workerFiles;
      const file = files.find(({ path }) => path === `./${params.name}`);
      return file ? new Response(file) : new Response(null, { status: 404 });
    },
  },
  development: isDevelopment && { hmr: true, console: true },
  // Otherwise, on Linux, a second server on this port would start and take some of its requests.
  reusePort: false,
});

console.log(`🚀 Demo running at ${server.url}`);

/** Without this, a bad URL would only show in the browser. */
function checkStarlingUrl(): void {
  const url = process.env.BUN_PUBLIC_STARLING_URL;
  if (!url || !/^https?:\/\//.test(url) || !URL.canParse(url)) {
    throw new Error(
      "Set BUN_PUBLIC_STARLING_URL to Starling's public address, such as https://starling.example.com",
    );
  }
}

/** Bun doesn't bundle a worker from the page's `new Worker(…)`, so it's built apart from the page. */
async function bundleWorker(): Promise<Bun.BuildArtifact[]> {
  const { outputs } = await Bun.build({
    entrypoints: [
      `${import.meta.dir}/database.worker.ts`,
      // StarlingDB loads this from beside the worker, by the name it has here.
      Bun.fileURLToPath(
        import.meta.resolve("@byearlybird/starling-db/starlingdb_bg.wasm"),
      ),
    ],
    naming: "[name].[ext]",
    loader: { ".wasm": "copy" },
    minify: !isDevelopment,
  });
  return outputs;
}
