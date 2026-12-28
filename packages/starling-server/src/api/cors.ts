import type { BunRequest, Server } from "bun";

/** The websites whose pages may call the auth and sync APIs: any, or these origins, such as `https://app.example.com`. */
export type AllowedOrigins = "*" | string[];

type Handler<Path extends string> = (
  req: BunRequest<Path>,
  server: Server<unknown>,
) => Promise<Response>;

/** Even "*" is safe on a route that ignores cookies: another site can't act as a user without their token. */
export function withCors<Path extends string>(
  allowedOrigins: AllowedOrigins,
  handle: Handler<Path>,
): Handler<Path> {
  return async (req, server) => {
    const response =
      req.method === "OPTIONS"
        ? new Response(null, { status: 204 })
        : await handle(req, server);
    const { headers } = response;
    headers.set("access-control-allow-methods", "GET, POST");
    headers.set("access-control-allow-headers", "Authorization, Content-Type");
    headers.set("access-control-expose-headers", "Retry-After");
    if (allowedOrigins === "*") {
      headers.set("access-control-allow-origin", "*");
      return response;
    }
    // The reply depends on who asks, so a cache mustn't share it between origins.
    headers.set("vary", "Origin");
    const origin = req.headers.get("origin");
    if (origin && allowedOrigins.includes(origin)) {
      headers.set("access-control-allow-origin", origin);
    }
    return response;
  };
}
