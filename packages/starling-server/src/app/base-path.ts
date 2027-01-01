const FILES_PATH_END = "/admin/";

/**
 * Where Starling is mounted, such as `/starling`, or empty for the root. Only the server knows, and
 * tells the page by the `<base>` it adds, which names the folder of the page's own files.
 */
export const BASE_PATH = readBasePath();

function readBasePath(): string {
  const { pathname } = new URL(document.baseURI);
  if (!pathname.endsWith(FILES_PATH_END)) {
    throw new Error(
      `Expected the page's <base> to end with ${FILES_PATH_END}, but it is ${pathname}`,
    );
  }
  return pathname.slice(0, -FILES_PATH_END.length);
}
