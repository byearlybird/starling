import { BASE_PATH } from "@starling/contract";

/** One of the dashboard's built files, such as `index.html`, or `null` if it has none by that name. */
export type ReadDashboardFile = (name: string) => Promise<Blob | null>;

const ADMIN_PATH = `${BASE_PATH}/admin`;
const ADMIN_API_PATH = `${ADMIN_PATH}/api`;
/** The one page that's for users, so its address doesn't say "admin". */
const RESET_PAGE_PATH = `${BASE_PATH}/auth/reset`;

/** Where the pages expect their scripts and styles. */
export const DASHBOARD_FILES_PATH = `${ADMIN_PATH}/`;

/** Answers a `GET` of one of the dashboard's pages or files, and `null` for anything else. */
export async function answerDashboard(
  readFile: ReadDashboardFile,
  req: Request,
): Promise<Response | null> {
  if (req.method !== "GET") return null;
  const { pathname } = new URL(req.url);
  if (!isDashboardPath(pathname)) return null;

  const file = pathname.startsWith(DASHBOARD_FILES_PATH)
    ? await readFile(pathname.slice(DASHBOARD_FILES_PATH.length))
    : null;
  // The page's own router shows what's at any other path.
  const body = file ?? (await readFile("index.html"));
  if (!body) throw new Error("Starling's dashboard has no index.html");
  return new Response(body);
}

function isDashboardPath(pathname: string): boolean {
  if (pathname === RESET_PAGE_PATH || pathname === ADMIN_PATH) return true;
  const isAdminApi =
    pathname === ADMIN_API_PATH || pathname.startsWith(`${ADMIN_API_PATH}/`);
  return pathname.startsWith(DASHBOARD_FILES_PATH) && !isAdminApi;
}
