// Makes `dist/`, the package to publish. In this repository the server runs from source, and imports
// `@starling/contract`, which isn't on npm, and bundles the dashboard as it starts. So the package
// holds the contract and the built dashboard.
import { $ } from "bun";
import tailwind from "bun-plugin-tailwind";
import manifest from "./package.json";

await $`rm -rf dist`;

await Bun.build({
  entrypoints: [
    "src/index.ts",
    "src/prebuilt-dashboard.ts",
    "src/bun-sqlite.ts",
  ],
  root: "src",
  outdir: "dist",
  target: "bun",
  external: Object.keys(manifest.dependencies),
  dts: true,
});

await Bun.build({
  entrypoints: ["src/cloudflare/define-starling.ts"],
  root: "src",
  outdir: "dist",
  target: "browser",
  external: [...Object.keys(manifest.dependencies), "cloudflare:*", "node:*"],
  dts: true,
});

await Bun.build({
  entrypoints: ["src/app/index.html"],
  outdir: "dist/dashboard",
  naming: {
    entry: "[name].[ext]",
    chunk: "[name]-[hash].[ext]",
    asset: "[name]-[hash].[ext]",
  },
  publicPath: "/admin/",
  define: { "process.env.NODE_ENV": '"production"' },
  minify: true,
  plugins: [tailwind],
});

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
        ".": { types: "./index.d.ts", default: "./index.js" },
        "./dashboard": {
          types: "./prebuilt-dashboard.d.ts",
          default: "./prebuilt-dashboard.js",
        },
        "./bun-sqlite": {
          types: "./bun-sqlite.d.ts",
          default: "./bun-sqlite.js",
        },
        "./cloudflare": {
          types: "./cloudflare/define-starling.d.ts",
          default: "./cloudflare/define-starling.js",
        },
      },
    },
    null,
    2,
  ),
);

console.log("Built dist");
