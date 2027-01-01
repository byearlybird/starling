import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      // All of them, or a developer's own .env would fill in the rest. Blank means the default.
      miniflare: {
        bindings: {
          ADMIN_PASSWORD: "correct horse battery",
          ALLOWED_ORIGINS: "",
          DASHBOARD_NAME: "Acme",
        },
      },
    }),
  ],
  test: {
    setupFiles: ["./src/test-setup.ts"],
    // Stretching passwords is slow by design.
    testTimeout: 30_000,
  },
});
