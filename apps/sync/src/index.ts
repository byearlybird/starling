import { serve } from "bun";
import { mkdirSync } from "node:fs";
import { createApiRoutes } from "./api";
import index from "./index.html";
import type { TrustProxy } from "./rate-limit";
import { openDatabase } from "./user-store";

const DATA_DIR = "data";
const MIN_ADMIN_PASSWORD_LENGTH = 12;

// `bun dev` passes --hot. Deploy with `bun start`.
const isDevelopment =
  process.env.NODE_ENV !== "production" &&
  process.execArgv.some((flag) => flag === "--hot" || flag === "--watch");

const adminPassword = readAdminPassword();
const trustProxy = readTrustProxy();
mkdirSync(DATA_DIR, { recursive: true });
const db = openDatabase(`${DATA_DIR}/sync.sqlite`);

const server = serve({
  routes: {
    // Serve index.html for all unmatched routes.
    "/*": index,
    ...createApiRoutes({
      db,
      filesDir: `${DATA_DIR}/users`,
      adminPassword,
      secureCookie: !isDevelopment,
      trustProxy,
    }),
  },

  development: isDevelopment && { hmr: true, console: true },
});

console.log(`🚀 Server running at ${server.url}`);

function readAdminPassword(): string {
  const password = process.env.ADMIN_PASSWORD;
  if (!password || password.length < MIN_ADMIN_PASSWORD_LENGTH) {
    throw new Error(
      `Set ADMIN_PASSWORD to at least ${MIN_ADMIN_PASSWORD_LENGTH} characters (see .env.example)`,
    );
  }
  return password;
}

function readTrustProxy(): TrustProxy {
  const value = process.env.TRUST_PROXY || "false";
  switch (value) {
    case "false":
      return "none";
    case "true":
      return "x-forwarded-for";
    case "x-real-ip":
      return "x-real-ip";
    default:
      throw new Error(
        `TRUST_PROXY must be "true", "false" or "x-real-ip", not "${value}"`,
      );
  }
}
