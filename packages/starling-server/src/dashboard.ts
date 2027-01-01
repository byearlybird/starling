import { BASE_PATH } from "@starling/contract";

/** One of the dashboard's built files, such as `index.html`, or `null` if it has none by that name. */
export type ReadDashboardFile = (name: string) => Promise<Blob | null>;

/** Where the pages expect their scripts and styles. Most pages are under it too. */
export const DASHBOARD_FILES_PATH = `${BASE_PATH}/admin/`;
const ADMIN_API_PATH = `${DASHBOARD_FILES_PATH}api/`;
const OTHER_PAGE_PATHS = [`${BASE_PATH}/admin`, `${BASE_PATH}/auth/reset`];

/** Answers a `GET` of one of the dashboard's pages or files, and `null` for anything else. */
export async function answerDashboard(
  readFile: ReadDashboardFile,
  req: Request,
): Promise<Response | null> {
  if (req.method !== "GET") return null;
  const { pathname } = new URL(req.url);
  const mayBeFile =
    pathname.startsWith(DASHBOARD_FILES_PATH) &&
    !pathname.startsWith(ADMIN_API_PATH);
  if (!mayBeFile && !OTHER_PAGE_PATHS.includes(pathname)) return null;

  const file = mayBeFile
    ? await readFile(pathname.slice(DASHBOARD_FILES_PATH.length))
    : null;
  // The page's own router shows what's at any other path.
  const body = file ?? (await readFile("index.html"));
  if (!body) throw new Error("Starling's dashboard has no index.html");
  return new Response(body);
}
