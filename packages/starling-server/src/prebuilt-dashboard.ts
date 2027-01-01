import { readdirSync } from "node:fs";
import path from "node:path";

// Plain files, as Bun can't serve the manifest it makes of an HTML import from inside a package.
const FILES_DIR = path.join(import.meta.dir, "dashboard");

/** Routes for `Bun.serve`: the dashboard, at `/admin`. */
export const dashboard: Record<string, Response> = {
  "/admin": serveFile("index.html"),
  "/admin/*": serveFile("index.html"),
  ...Object.fromEntries(
    readdirSync(FILES_DIR).map((name) => [`/admin/${name}`, serveFile(name)]),
  ),
};

function serveFile(name: string): Response {
  return new Response(Bun.file(path.join(FILES_DIR, name)));
}
