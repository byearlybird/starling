// Makes `dist/`, the package that's published. In this repository the client runs from source, and
// imports `@starling/account-key` and `@starling/contract`, which aren't on npm. So the package holds
// both.
import { cp, writeFile } from "node:fs/promises";
import { build } from "vite-plus/pack";
import manifest from "./package.json" with { type: "json" };

const entries = Object.values(manifest.exports);

await build({
  entry: entries,
  platform: "browser",
  dts: true,
});

await cp("README.md", "dist/README.md");
await cp("../../LICENSE", "dist/LICENSE");
await writeFile(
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
