import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";

// Starling for Node: `dist/server/main.js`, which serves `dist/dashboard`.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  builder: {},
  environments: {
    client: { build: { outDir: "dist/dashboard" } },
    ssr: {
      build: {
        outDir: "dist/server",
        rollupOptions: { input: "src/node/main.ts" },
      },
    },
  },
});
