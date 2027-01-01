import { playwright } from "vite-plus/test/browser-playwright";
import { defineConfig } from "vite-plus";

export default defineConfig({
  // Bundles what isn't in package.json's `dependencies`: `@starling/account-key` and
  // `@starling/contract`, which aren't on npm.
  pack: {
    entry: [
      "src/index.ts",
      "src/worker/index.ts",
      "src/worker/serve.ts",
      "src/worker/memory.ts",
      "src/react/index.ts",
    ],
    platform: "browser",
    dts: true,
    // Writes package.json's `exports`: the source in this repository, and `dist` once published.
    exports: { devExports: true },
  },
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
