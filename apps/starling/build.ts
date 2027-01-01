// Makes `dist/`, the dashboard's files. Wrangler runs this before it starts or deploys Starling.
import tailwind from "bun-plugin-tailwind";

await Bun.$`rm -rf dist`;
await Bun.build({
  entrypoints: ["src/app/index.html"],
  outdir: "dist",
  publicPath: "/",
  naming: {
    entry: "dashboard.[ext]",
    chunk: "assets/[name]-[hash].[ext]",
    asset: "assets/[name]-[hash].[ext]",
  },
  plugins: [tailwind],
  minify: true,
});
