import type { BunRequest, Server } from "bun";
import type { Database } from "bun:sqlite";
import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { onError, ORPCError, ValidationError } from "@orpc/server";
import { ResponseHeadersPlugin } from "@orpc/server/plugins";
import type { AllowedOrigins } from "./allowed-origins";
import { admin } from "./admin-routes";
import { deriveSessionKey } from "./admin-session";
import { auth } from "./auth-routes";
import { API_PATH } from "@sync/contract";
import { withCors } from "./cors";
import { createSyncHandler } from "./database-routes";
import type { Context } from "./orpc";
import { reset } from "./reset-routes";
import {
  createRateLimiter,
  readClientKey,
  type TrustProxy,
} from "./rate-limit";

const MINUTE_MS = 60 * 1000;

type ApiOptions = {
  db: Database;
  usersDir: string;
  adminPassword: string;
  secureCookie: boolean;
  trustProxy: TrustProxy;
  allowedOrigins: AllowedOrigins;
};

const handler = new OpenAPIHandler(
  { auth, reset, admin },
  {
    plugins: [new ResponseHeadersPlugin()],
    clientInterceptors: [onError(explainError)],
  },
);

/** Routes for `Bun.serve`. */
export function createApiRoutes({
  db,
  usersDir,
  adminPassword,
  secureCookie,
  trustProxy,
  allowedOrigins,
}: ApiOptions) {
  const shared = {
    db,
    usersDir,
    adminPassword,
    adminSessionKey: deriveSessionKey(adminPassword),
    secureCookie,
    rateLimiters: {
      signUp: createRateLimiter({ maxRequests: 20, windowMs: 60 * MINUTE_MS }),
      signIn: createRateLimiter({ maxRequests: 20, windowMs: MINUTE_MS }),
      adminSignIn: createRateLimiter({ maxRequests: 10, windowMs: MINUTE_MS }),
    },
  };

  async function serveApi(
    req: BunRequest,
    server: Server<unknown>,
  ): Promise<Response> {
    const context: Context = {
      ...shared,
      clientKey: readClientKey(req, server, trustProxy),
      reqHeaders: req.headers,
      resHeaders: new Headers(),
      cookies: req.cookies,
    };
    const { response } = await handler.handle(req, {
      prefix: API_PATH,
      context,
    });
    return response ?? notFound();
  }

  const syncRoute = withCors(allowedOrigins, createSyncHandler(db, usersDir));

  return {
    // Without CORS, as the admin's routes trust a cookie.
    [`${API_PATH}/*`]: serveApi,
    [`${API_PATH}/auth/*`]: withCors(allowedOrigins, serveApi),
    [`${API_PATH}/databases/:name/sync`]: {
      OPTIONS: syncRoute,
      POST: syncRoute,
    },
  };
}

/** Shaped like oRPC's own errors, so every failure reads the same. */
function notFound(): Response {
  const error = new ORPCError("NOT_FOUND");
  return Response.json(error.toJSON(), { status: error.status });
}

function explainError(error: unknown): void {
  if (!(error instanceof ORPCError)) {
    // A bug, which oRPC would otherwise answer 500 without a word.
    console.error(error);
    return;
  }
  const { code, cause } = error;
  if (!(cause instanceof ValidationError)) return;
  if (code === "BAD_REQUEST") {
    // In place of oRPC's "Input validation failed", as the dashboard shows the message.
    const message = cause.issues.map((issue) => issue.message).join("; ");
    throw new ORPCError("BAD_REQUEST", { message });
  }
  // Also a bug. Only the issues, as the error itself holds the reply.
  console.error("A reply doesn't fit the contract", cause.issues);
}
