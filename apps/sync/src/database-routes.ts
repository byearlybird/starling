import type { Database } from "bun:sqlite";
import type { BunRequest } from "bun";
import { ORPCError } from "@orpc/server";
import { handleSync } from "@starlingdb/core/http";
import type { AllowedOrigins } from "./allowed-origins";
import { readBearerToken } from "./bearer-token";
import { isDatabaseName, openUserDatabase } from "./user-files";
import { findUserByToken } from "./user-store";

type DatabaseRoutesOptions = {
  db: Database;
  filesDir: string;
  allowedOrigins: AllowedOrigins;
};

/** Outside the contract, as the bodies are StarlingDB's own sync protocol. */
export function createSyncRoute({
  db,
  filesDir,
  allowedOrigins,
}: DatabaseRoutesOptions) {
  async function answer(req: BunRequest<"/:name">): Promise<Response> {
    const token = readBearerToken(req.headers);
    const user = token && findUserByToken(db, token, Date.now());
    if (!user) {
      return refuse("UNAUTHORIZED", "Missing, expired or revoked token");
    }
    const { name } = req.params;
    if (!isDatabaseName(name)) {
      return refuse(
        "BAD_REQUEST",
        "Expected a database name of 1 to 64 lowercase letters, digits, - or _",
      );
    }
    return handleSync(req, openUserDatabase(filesDir, user.id, name));
  }

  return {
    OPTIONS: (req: BunRequest<"/:name">) =>
      new Response(null, {
        status: 204,
        headers: corsHeadersFor(req, allowedOrigins),
      }),
    POST: async (req: BunRequest<"/:name">) => {
      const response = await answer(req);
      for (const [name, value] of corsHeadersFor(req, allowedOrigins)) {
        response.headers.set(name, value);
      }
      return response;
    },
  };
}

/** Even "*" is safe here, as this route ignores cookies. */
function corsHeadersFor(req: Request, allowedOrigins: AllowedOrigins): Headers {
  const headers = new Headers({
    "access-control-allow-methods": "POST",
    "access-control-allow-headers": "Authorization, Content-Type",
  });
  if (allowedOrigins === "*") {
    headers.set("access-control-allow-origin", "*");
    return headers;
  }
  // The reply depends on who asks, so a cache mustn't share it between origins.
  headers.set("vary", "Origin");
  const origin = req.headers.get("origin");
  if (origin && allowedOrigins.includes(origin)) {
    headers.set("access-control-allow-origin", origin);
  }
  return headers;
}

/** Shaped like oRPC's own errors, so every failure reads the same. */
function refuse(
  code: "UNAUTHORIZED" | "BAD_REQUEST",
  message: string,
): Response {
  const error = new ORPCError(code, { message });
  return Response.json(error.toJSON(), { status: error.status });
}
