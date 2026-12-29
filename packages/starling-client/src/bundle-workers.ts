/**
 * Bundles an app's workers with Bun, which doesn't do so from the page's `new Worker(…)`. Each comes
 * out as `<name>.js`, with StarlingDB's WebAssembly file beside them, where the database's worker
 * looks for it. So serve all of `outputs` from one folder, each by its own name.
 *
 * Without an `outdir`, the files stay in memory.
 */
export function bundleWorkers({
  entrypoints,
  isDevelopment,
  outdir,
}: {
  entrypoints: string[];
  isDevelopment: boolean;
  outdir?: string;
}): Promise<Bun.BuildOutput> {
  const wasmFile = Bun.fileURLToPath(
    import.meta.resolve("@byearlybird/starling-db/starling-db_bg.wasm"),
  );
  return Bun.build({
    entrypoints: [...entrypoints, wasmFile],
    outdir,
    naming: "[name].[ext]",
    loader: { ".wasm": "copy" },
    development: isDevelopment,
    minify: !isDevelopment,
  });
}
