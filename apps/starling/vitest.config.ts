import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
  plugins: [
    cloudflareTest({
      config: true,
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
    setupFiles: ["./src/cloudflare/test-setup.ts"],
    // Stretching passwords is slow by design.
    testTimeout: 30_000,
  },
});
