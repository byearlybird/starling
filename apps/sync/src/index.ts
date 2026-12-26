import { serve } from "bun";
import { mkdirSync } from "node:fs";
import { createApiRoutes } from "./api";
import index from "./index.html";
import { parseSettings } from "./settings";
import { openDatabase } from "./user-store";

const DATA_DIR = "data";

// `bun dev` passes --hot. Deploy with `bun start`.
const isDevelopment =
  process.env.NODE_ENV !== "production" &&
  process.execArgv.some((flag) => flag === "--hot" || flag === "--watch");

const settings = parseSettings(process.env);
mkdirSync(DATA_DIR, { recursive: true });
const db = openDatabase(`${DATA_DIR}/sync.sqlite`);

const server = serve({
  port: settings.PORT,
  routes: {
    // Serve index.html for all unmatched routes.
    "/*": index,
    ...createApiRoutes({
      db,
      filesDir: `${DATA_DIR}/users`,
      adminPassword: settings.ADMIN_PASSWORD,
      secureCookie: !isDevelopment,
      trustProxy: settings.TRUST_PROXY,
      allowedOrigins: settings.ALLOWED_ORIGINS,
    }),
  },

  development: isDevelopment && { hmr: true, console: true },
  // Otherwise, on Linux, a second server on this port would start and take some of its requests.
  reusePort: false,
});

console.log(`🚀 Server running at ${server.url}`);
