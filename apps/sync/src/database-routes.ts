import type { Database } from "bun:sqlite";
import type { BunRequest } from "bun";
import { ORPCError } from "@orpc/server";
import { handleSync } from "@starlingdb/core/http";
import { readBearerToken } from "./bearer-token";
import { isDatabaseName, openUserDatabase } from "./user-databases";
import { findUserByToken } from "./user-store";

/** Outside the contract, as the bodies are StarlingDB's own sync protocol. */
export function createSyncHandler(db: Database, usersDir: string) {
  return async (req: BunRequest<"/:name">): Promise<Response> => {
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
    return handleSync(req, openUserDatabase(usersDir, user.id, name));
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
