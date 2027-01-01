import tailwind from "bun-plugin-tailwind";
import path from "node:path";
import type { ReadDashboardFile } from "./dashboard";

/**
 * Into `outdir`, or into memory without one. Without a `publicPath`, the files name each other
 * relatively, so they work under any base path.
 */
export function buildDashboard(outdir?: string): Promise<Bun.BuildOutput> {
  return Bun.build({
    entrypoints: [path.join(import.meta.dir, "app/index.html")],
    outdir,
    naming: {
      entry: "[name].[ext]",
      chunk: "[name]-[hash].[ext]",
      asset: "[name]-[hash].[ext]",
    },
    define: { "process.env.NODE_ENV": '"production"' },
    minify: true,
    plugins: [tailwind],
  });
}

let build: Promise<Bun.BuildOutput> | undefined;

/**
 * For running from source, where nothing has built the dashboard. Outside production each load of
 * the page builds it again, so reloading picks up a change.
 */
export const readBuiltDashboardFile: ReadDashboardFile = async (name) => {
  const isPageLoadInDevelopment =
    name === "index.html" && process.env.NODE_ENV !== "production";
  if (!build || isPageLoadInDevelopment) build = buildDashboard();
  const { outputs } = await build;
  return outputs.find((file) => path.basename(file.path) === name) ?? null;
};
