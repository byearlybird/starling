import { serve } from "bun";
import { createStarlingServer } from "@byearlybird/starling-server";
import { readSettings } from "./settings";

// `bun dev` passes --hot. Deploy with `bun start`.
const isDevelopment =
  process.env.NODE_ENV !== "production" &&
  process.execArgv.some((flag) => flag === "--hot" || flag === "--watch");

const starling = createStarlingServer({
  ...readSettings(process.env),
  dataDir: "data",
  secureCookie: !isDevelopment,
});

const server = serve({
  port: process.env.PORT || 3000,
  routes: {
    ...starling.routes,
    // The health check that ONCE and Railway ask for.
    "/up": new Response("OK"),
  },
  development: isDevelopment && { hmr: true, console: true },
  // Otherwise, on Linux, a second server on this port would start and take some of its requests.
  reusePort: false,
});

console.log(`🚀 Starling running at ${server.url}, with its dashboard at ${server.url}admin`);

// Without this, a container ignores being stopped, and is killed after a delay.
process.once("SIGTERM", () => process.exit());
