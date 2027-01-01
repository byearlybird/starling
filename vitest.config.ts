import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      "apps/starling",
      "packages/starling-client/vitest.browser.config.ts",
      {
        test: {
          name: "node",
          include: ["{libs,packages}/*/src/**/*.test.{ts,tsx}"],
          // Stretching passwords is slow by design.
          testTimeout: 30_000,
        },
      },
    ],
  },
});
