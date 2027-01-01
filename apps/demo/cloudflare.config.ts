import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "starling-demo",
    compatibilityDate: "2026-12-17",
    assets: { notFoundHandling: "single-page-application" },
  },
});
