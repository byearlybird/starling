import tailwind from "bun-plugin-tailwind";
import { fileURLToPath } from "node:url";

const outfile = "dist/sync";

await Bun.build({
  entrypoints: [
    "src/index.ts",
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
  compile: { outfile },
});

console.log(`Built ${outfile}`);
