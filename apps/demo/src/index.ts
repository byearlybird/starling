import { bundleWorkers } from "@byearlybird/starling-client/bundle-workers";
import { createStarling } from "@byearlybird/starling-server";
import { dashboard } from "@byearlybird/starling-server/dashboard";
import { sqlite } from "@byearlybird/starling-server/bun-sqlite";
import { serve } from "bun";
import index from "./index.html";

// `bun dev` passes --hot. Deploy with `bun start:demo`.
const isDevelopment =
  process.env.NODE_ENV !== "production" &&
  process.execArgv.some((flag) => flag === "--hot" || flag === "--watch");

const starling = createStarling({
  // Apart from the standalone Starling's, which `bun dev` also runs.
  store: sqlite({ path: "data/demo" }),
  adminPassword: readAdminPassword(),
  secureCookie: !isDevelopment,
  // The header that Railway's proxy puts the client's address in.
  trustProxy: process.env.RAILWAY_ENVIRONMENT_NAME ? "x-real-ip" : null,
  dashboardName: "Starling demo",
});

const workerFiles = await bundleWorker();

const server = serve({
  port: process.env.PORT || 3001,
  routes: {
    "/*": index,
    ...dashboard,
    "/api/*": (req, server) =>
      starling.handle(req, { remoteAddress: server.requestIP(req)?.address }),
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

console.log(
  `🚀 Demo running at ${server.url}, with its dashboard at ${server.url}admin`,
);

// Without this, a container ignores being stopped, and is killed after a delay.
process.once("SIGTERM", () => {
  starling.close();
  process.exit();
});

function readAdminPassword(): string {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) {
    throw new Error("Set the environment variable ADMIN_PASSWORD");
  }
  return password;
}

async function bundleWorker(): Promise<Bun.BuildArtifact[]> {
  const { outputs } = await bundleWorkers({
    entrypoints: [`${import.meta.dir}/database.worker.ts`],
    isDevelopment,
  });
  return outputs;
}
