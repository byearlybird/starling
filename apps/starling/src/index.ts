import { serve } from "bun";
import { mkdirSync } from "node:fs";
import { createApiRoutes } from "./api/api";
import { openDatabase } from "./api/user-store";
import dashboard from "./app/index.html";
import { startBackups } from "./backup";
import { readSettings } from "./settings";

// `bun dev` passes --hot. Deploy with `bun start`.
const isDevelopment =
  process.env.NODE_ENV !== "production" &&
  process.execArgv.some((flag) => flag === "--hot" || flag === "--watch");

// Read first, so that a bad setting stops the server before it makes any files.
const { backup, ...settings } = readSettings(process.env);

const DATA_DIR = "data";
mkdirSync(DATA_DIR, { recursive: true });
const db = openDatabase(`${DATA_DIR}/sync.sqlite`);
const usersDir = `${DATA_DIR}/users`;

const server = serve({
  port: process.env.PORT || 3000,
  routes: {
    "/admin": dashboard,
    "/admin/*": dashboard,
    ...createApiRoutes({
      ...settings,
      db,
      usersDir,
      secureCookie: !isDevelopment,
    }),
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

if (backup) startBackups({ db, usersDir, settings: backup });

// Without this, a container ignores being stopped, and is killed after a delay.
process.once("SIGTERM", () => process.exit());
