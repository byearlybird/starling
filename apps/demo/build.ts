// Makes `dist/`, all of the demo. Wrangler runs this before it starts or deploys it.
import { bundleWorkers } from "@byearlybird/starling-client/bundle-workers";
import tailwind from "bun-plugin-tailwind";

checkStarlingUrl();

await Bun.$`rm -rf dist`;
await Bun.build({
  entrypoints: ["src/index.html"],
  outdir: "dist",
  publicPath: "/",
  env: "BUN_PUBLIC_*",
  plugins: [tailwind],
  minify: true,
});
await bundleWorkers({
  entrypoints: ["src/database.worker.ts"],
  isDevelopment: false,
  outdir: "dist/workers",
});

/** Without this, a bad URL would only show in the browser. */
function checkStarlingUrl(): void {
  const url = process.env.BUN_PUBLIC_STARLING_URL;
  if (!url || !/^https?:\/\//.test(url) || !URL.canParse(url)) {
    throw new Error(
      "Set BUN_PUBLIC_STARLING_URL to Starling's public address, such as https://starling.example.com",
    );
  }
}
