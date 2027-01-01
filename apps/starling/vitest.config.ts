import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";
import { TEST_ENV } from "./src/test-env";

// Stretching passwords is slow by design.
const testTimeout = 30_000;

// The tests of `api/` run on both hosts.
export default defineConfig({
  test: {
    projects: [
      {
        plugins: [
          cloudflareTest({
            config: true,
            // All of them, or a developer's own .env would fill in the rest.
            miniflare: { bindings: TEST_ENV },
          }),
        ],
        test: {
          name: "starling-cloudflare",
          include: ["src/{api,cloudflare}/*.test.ts"],
          setupFiles: ["./src/cloudflare/test-setup.ts"],
          testTimeout,
        },
      },
      {
        test: {
          name: "starling-node",
          include: ["src/*.test.ts", "src/{api,node}/*.test.ts"],
          testTimeout,
        },
      },
    ],
  },
});
