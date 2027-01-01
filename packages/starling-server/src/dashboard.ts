import type { BasePath } from "./api/handle-request";

/** One of the dashboard's built files, such as `index.html`, or `null` if it has none by that name. */
export type ReadDashboardFile = (name: string) => Promise<Blob | null>;

/** Answers a `GET` of one of the dashboard's pages or files, and `null` for anything else. */
export async function answerDashboard(
  readFile: ReadDashboardFile,
  basePath: BasePath,
  req: Request,
): Promise<Response | null> {
  if (req.method !== "GET") return null;
  const { pathname } = new URL(req.url);
  // Most pages are under it too.
  const filesPath = `${basePath}/admin/`;
  const mayBeFile =
    pathname.startsWith(filesPath) && !pathname.startsWith(`${filesPath}api/`);
  const otherPagePaths = [`${basePath}/admin`, `${basePath}/auth/reset`];
  if (!mayBeFile && !otherPagePaths.includes(pathname)) return null;

  const file = mayBeFile
    ? await readFile(pathname.slice(filesPath.length))
    : null;
  if (file) return new Response(file);

  // The page's own router shows what's at any other path.
  const page = await readFile("index.html");
  if (!page) throw new Error("Starling's dashboard has no index.html");
  const html = await page.text();
  if (!html.includes("<head>")) {
    throw new Error("Starling's dashboard has no <head> to put its base in");
  }
  // The page names its scripts and styles relative to itself, and can be at any depth.
  return new Response(
    html.replace("<head>", `<head><base href="${filesPath}" />`),
    { headers: { "content-type": "text/html;charset=utf-8" } },
  );
}
