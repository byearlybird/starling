import { API_PATH } from "@starling/contract";
import { readdirSync, readFileSync } from "node:fs";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import path from "node:path";
import { buffer } from "node:stream/consumers";
import type { AccountsApi } from "../api/api";

const CONTENT_TYPES: Record<string, string> = {
  ".css": "text/css",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

/** Serves the API, and the built dashboard in `dashboardDirectory` at every other path. */
export function createHttpServer(
  answer: AccountsApi,
  dashboardDirectory: string,
): Server {
  const files = readFiles(dashboardDirectory);

  async function handle(req: IncomingMessage, res: ServerResponse) {
    // Joined as text, as a path like `//elsewhere` would replace the host.
    const url = new URL(`http://${req.headers.host}${req.url}`);
    const isForApi = url.pathname.startsWith(`${API_PATH}/`);
    const response = isForApi
      ? await answer(
          await toRequest(req, url),
          req.socket.remoteAddress ?? "unknown",
        )
      : toFileResponse(files, url.pathname);
    res.statusCode = response.status;
    res.setHeaders(response.headers);
    res.end(new Uint8Array(await response.arrayBuffer()));
  }

  return createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      console.error(error);
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    });
  });
}

async function toRequest(req: IncomingMessage, url: URL): Promise<Request> {
  const headers = new Headers();
  for (const [name, values] of Object.entries(req.headersDistinct)) {
    for (const value of values ?? []) headers.append(name, value);
  }
  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  const body = hasBody ? new Uint8Array(await buffer(req)) : undefined;
  return new Request(url, { method: req.method, headers, body });
}

/** By path. They're read once, so a request can't reach any other file. */
function readFiles(directory: string): Map<string, Uint8Array<ArrayBuffer>> {
  const entries = readdirSync(directory, {
    recursive: true,
    withFileTypes: true,
  });
  return new Map(
    entries
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const file = path.join(entry.parentPath, entry.name);
        const urlPath = `/${path.relative(directory, file).replaceAll(path.sep, "/")}`;
        return [urlPath, new Uint8Array(readFileSync(file))];
      }),
  );
}

/** The dashboard is every page that isn't a file. */
function toFileResponse(
  files: Map<string, Uint8Array<ArrayBuffer>>,
  pathname: string,
): Response {
  const name = files.has(pathname) ? pathname : "/index.html";
  const type = CONTENT_TYPES[path.extname(name)] ?? "application/octet-stream";
  return new Response(files.get(name), { headers: { "content-type": type } });
}
