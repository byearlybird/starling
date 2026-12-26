import type { BunRequest, Server } from "bun";
import type { Database } from "bun:sqlite";
import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { onError, ORPCError, ValidationError } from "@orpc/server";
import { CORSPlugin, ResponseHeadersPlugin } from "@orpc/server/plugins";
import type { AllowedOrigins } from "./allowed-origins";
import { admin } from "./admin-routes";
import { deriveSessionKey } from "./admin-session";
import { auth } from "./auth-routes";
import { API_PATH } from "@sync/contract";
import { createSyncRoute } from "./database-routes";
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
  filesDir: string;
  adminPassword: string;
  secureCookie: boolean;
  trustProxy: TrustProxy;
  allowedOrigins: AllowedOrigins;
};

/** Apart from auth's, as these routes trust a cookie and so must not allow other origins. */
const adminHandler = new OpenAPIHandler(
  { admin },
  {
    plugins: [new ResponseHeadersPlugin()],
    clientInterceptors: [onError(explainError)],
  },
);

/** Only for the page that Sync itself serves, so other origins aren't allowed. */
const resetHandler = new OpenAPIHandler(
  { reset },
  { clientInterceptors: [onError(explainError)] },
);

/** Routes for `Bun.serve`. */
export function createApiRoutes({
  db,
  filesDir,
  adminPassword,
  secureCookie,
  trustProxy,
  allowedOrigins,
}: ApiOptions) {
  const shared = {
    db,
    filesDir,
    adminPassword,
    adminSessionKey: deriveSessionKey(adminPassword),
    secureCookie,
    rateLimiters: {
      signUp: createRateLimiter({ maxRequests: 20, windowMs: 60 * MINUTE_MS }),
      signIn: createRateLimiter({ maxRequests: 20, windowMs: MINUTE_MS }),
      adminSignIn: createRateLimiter({ maxRequests: 10, windowMs: MINUTE_MS }),
    },
  };

  function serveWith(handler: OpenAPIHandler<Context>) {
    return async (
      req: BunRequest,
      server: Server<unknown>,
    ): Promise<Response> => {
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
    };
  }

  return {
    [`${API_PATH}/*`]: notFound,
    [`${API_PATH}/auth/*`]: serveWith(createAuthHandler(allowedOrigins)),
    [`${API_PATH}/reset/*`]: serveWith(resetHandler),
    [`${API_PATH}/admin/*`]: serveWith(adminHandler),
    [`${API_PATH}/databases/:name/sync`]: createSyncRoute({
      db,
      filesDir,
      allowedOrigins,
    }),
  };
}

function createAuthHandler(allowedOrigins: AllowedOrigins) {
  return new OpenAPIHandler(
    { auth },
    {
      plugins: [
        // Even "*" is safe here: these routes ignore cookies, so another site
        // can't act as a user without already holding their token.
        new CORSPlugin({
          origin: allowedOrigins,
          allowMethods: ["GET", "POST"],
          allowHeaders: ["Authorization", "Content-Type"],
          exposeHeaders: ["Retry-After"],
        }),
        new ResponseHeadersPlugin(),
      ],
      clientInterceptors: [onError(explainError)],
    },
  );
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
