// Makes `dist/`, the package that's published. In this repository the client runs from source, and
// imports `@starling/account-key` and `@starling/contract`, which aren't on npm. So the package holds
// both.
import { $ } from "bun";
import manifest from "./package.json";

await $`rm -rf dist`;

await Bun.build({
  entrypoints: Object.values(manifest.exports),
  root: "src",
  outdir: "dist",
  target: "browser",
  external: [
    ...Object.keys(manifest.dependencies),
    ...Object.keys(manifest.peerDependencies),
  ],
  splitting: true,
  dts: true,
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
      exports: Object.fromEntries(
        Object.entries(manifest.exports).map(([entry, source]) => {
          const built = source.replace("./src/", "./").replace(/\.ts$/, "");
          return [entry, { types: `${built}.d.ts`, default: `${built}.js` }];
        }),
      ),
    },
    null,
    2,
  ),
);

console.log("Built dist");
