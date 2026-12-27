// Makes `dist/`, the package that's published. In this repository the client runs from source, and
// imports `@sync/account-key` and `@sync/contract`, which aren't on npm. So the package holds both.
import { $ } from "bun";
import manifest from "./package.json";

await $`rm -rf dist`;

await Bun.build({
  entrypoints: ["src/index.ts", "src/fields.ts"],
  outdir: "dist",
  target: "browser",
  external: Object.keys(manifest.dependencies),
  dts: true,
});

await $`cp README.md LICENSE dist`;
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
        "./fields": { types: "./fields.d.ts", default: "./fields.js" },
      },
    },
    null,
    2,
  ),
);

console.log("Built dist");
