import { serve } from "bun";
import index from "./index.html";

// `bun dev:demo` passes --hot. Deploy with `bun start:demo`.
const isDevelopment =
  process.env.NODE_ENV !== "production" &&
  process.execArgv.some((flag) => flag === "--hot" || flag === "--watch");

checkSyncUrl();

// Only serves the page. The page calls Sync itself, from the browser.
const server = serve({
  port: process.env.PORT || 3001,
  routes: { "/*": index },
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
