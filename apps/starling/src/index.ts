import { serve } from "bun";
import { API_PATH } from "@starling/contract";
import dashboard from "./app/index.html";
import { readSettings } from "./settings";
import { sqlite } from "./sqlite";
import { createStarling } from "./starling";

// `bun dev` passes --hot. Deploy with `bun start`.
const isDevelopment =
  process.env.NODE_ENV !== "production" &&
  process.execArgv.some((flag) => flag === "--hot" || flag === "--watch");

const starling = createStarling({
  ...readSettings(process.env),
  store: sqlite({ path: "data" }),
  secureCookie: !isDevelopment,
});

const server = serve({
  port: process.env.PORT || 3000,
  routes: {
    "/admin": dashboard,
    "/admin/*": dashboard,
    [`${API_PATH}/*`]: (req, server) =>
      starling.handle(req, { remoteAddress: server.requestIP(req)?.address }),
    // The health check that ONCE and Railway ask for.
    "/up": new Response("OK"),
  },
  development: isDevelopment && { hmr: true, console: true },
  // Otherwise, on Linux, a second server on this port would start and take some of its requests.
  reusePort: false,
});

console.log(
  `🚀 Starling running at ${server.url}, with its dashboard at ${server.url}admin`,
);

// Without this, a container ignores being stopped, and is killed after a delay.
process.once("SIGTERM", () => {
  starling.close();
  process.exit();
});
