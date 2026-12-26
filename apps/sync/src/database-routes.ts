import type { Database } from "bun:sqlite";
import type { BunRequest } from "bun";
import { ORPCError } from "@orpc/server";
import { handleSync } from "@starlingdb/core/http";
import { readBearerToken } from "./bearer-token";
import { isDatabaseName, openUserDatabase } from "./user-files";
import { findUserByToken } from "./user-store";

type DatabaseRoutesOptions = { db: Database; filesDir: string };

// Any origin is safe here, as these routes ignore cookies.
const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST",
  "access-control-allow-headers": "Authorization, Content-Type",
};

/** Outside the contract, as the bodies are StarlingDB's own sync protocol. */
export function createSyncRoute({ db, filesDir }: DatabaseRoutesOptions) {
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
    OPTIONS: () => new Response(null, { status: 204, headers: CORS_HEADERS }),
    POST: async (req: BunRequest<"/:name">) => {
      const response = await answer(req);
      for (const [name, value] of Object.entries(CORS_HEADERS)) {
        response.headers.set(name, value);
      }
      return response;
    },
  };
}

/** Shaped like oRPC's own errors, so every failure reads the same. */
function refuse(
  code: "UNAUTHORIZED" | "BAD_REQUEST",
  message: string,
): Response {
  const error = new ORPCError(code, { message });
  return Response.json(error.toJSON(), { status: error.status });
}
