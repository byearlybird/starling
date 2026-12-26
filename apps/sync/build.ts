import tailwind from "bun-plugin-tailwind";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    target: { type: "string" },
    outfile: { type: "string", default: "dist/starling" },
  },
});
const { outfile } = values;

await Bun.build({
  entrypoints: [
    "src/cli.ts",
    // StarlingDB reads this from beside its own code at startup, which the bundler can't see.
    fileURLToPath(import.meta.resolve("@starlingdb/core/starlingdb_bg.wasm")),
  ],
  plugins: [tailwind],
  minify: true,
  loader: { ".wasm": "file" },
  // Bun adds a hash by default, and StarlingDB looks for the original name.
  naming: { asset: "[name].[ext]" },
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
  compile: {
    outfile,
    // Settings come only from the environment, not from files where it happens to run.
    autoloadDotenv: false,
    autoloadBunfig: false,
    // This platform, unless told otherwise. Bun refuses any target it doesn't know.
    ...(values.target && {
      target: values.target as Bun.Build.CompileTarget,
    }),
  },
});

console.log(`Built ${outfile}`);
