// Makes `dist/`, the package to publish. In this repository the server runs from source, and imports
// `@starling/contract`, which isn't on npm, and bundles the dashboard as it's asked for. So the
// package holds the contract and the built dashboard.
import { $ } from "bun";
import manifest from "./package.json";
import { buildDashboard } from "./src/build-dashboard";

await $`rm -rf dist`;

await Bun.build({
  entrypoints: ["src/prebuilt-index.ts"],
  root: "src",
  outdir: "dist",
  target: "bun",
  external: Object.keys(manifest.dependencies),
  dts: true,
});

await buildDashboard("dist/dashboard");

await $`cp README.md ../../LICENSE dist`;
await Bun.write(
  "dist/package.json",
  JSON.stringify(
    {
      ...manifest,
      private: undefined,
      scripts: undefined,
      devDependencies: undefined,
      exports: {
        ".": { types: "./prebuilt-index.d.ts", default: "./prebuilt-index.js" },
      },
    },
    null,
    2,
  ),
);

console.log("Built dist");
