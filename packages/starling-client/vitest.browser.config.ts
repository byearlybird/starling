import { playwright } from "vite-plus/test/browser-playwright";
import { defineConfig } from "vite-plus";

export default defineConfig({
  // Found only once a test starts the worker, which would make Vite reload the page halfway.
  optimizeDeps: {
    include: [
      "@byearlybird/starling-db",
      "@byearlybird/starling-db/web",
      "@noble/ciphers/chacha.js",
      "@noble/ciphers/utils.js",
    ],
  },
  test: {
    name: "browser",
    include: ["browser-test/*.test.ts"],
    browser: {
      enabled: true,
      headless: true,
      screenshotFailures: false,
      provider: playwright(),
      instances: [{ browser: "chromium" }],
    },
  },
});
