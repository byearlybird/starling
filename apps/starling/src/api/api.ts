import type { Database } from "bun:sqlite";
import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { onError, ORPCError, ValidationError } from "@orpc/server";
import { ResponseHeadersPlugin } from "@orpc/server/plugins";
import { admin } from "./routes/admin";
import { deriveSessionKey } from "./admin-session";
import { auth } from "./routes/auth";
import { API_PATH, DATABASES_PATH } from "@starling/contract";
import { withCors, type AllowedOrigins } from "./cors";
import type { Context } from "./orpc";
import { reset } from "./routes/reset";
import { sync } from "./routes/sync";
import {
  createRateLimiter,
  readClientKey,
  type Connection,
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
  dashboardName: string;
};

export type HandleRequest = (
  req: Request,
  connection: Connection,
) => Promise<Response>;

const handler = new OpenAPIHandler(
  { auth, sync, admin, reset },
  {
    plugins: [new ResponseHeadersPlugin()],
    clientInterceptors: [onError(explainError)],
  },
);

export function createApi({
  db,
  usersDir,
  adminPassword,
  secureCookie,
  trustProxy,
  allowedOrigins,
  dashboardName,
}: ApiOptions): HandleRequest {
  const shared = {
    db,
    usersDir,
    adminPassword,
    adminSessionKey: deriveSessionKey(adminPassword),
    secureCookie,
    dashboardName,
    rateLimiters: {
      signUp: createRateLimiter({ maxRequests: 20, windowMs: 60 * MINUTE_MS }),
      signIn: createRateLimiter({ maxRequests: 20, windowMs: MINUTE_MS }),
      adminSignIn: createRateLimiter({ maxRequests: 10, windowMs: MINUTE_MS }),
    },
  };

  const answer: HandleRequest = async (req, connection) => {
    const context: Context = {
      ...shared,
      clientKey: readClientKey(req, connection, trustProxy),
      reqHeaders: req.headers,
      resHeaders: new Headers(),
    };
    const { response } = await handler.handle(req, {
      prefix: API_PATH,
      context,
    });
    return response ?? notFound();
  };
  const answerWithCors = withCors(allowedOrigins, answer);

  return (req, connection) => {
    const { pathname } = new URL(req.url);
    // The rest, as the admin's routes, trust a cookie, so other websites mustn't call them.
    const isForApps =
      pathname.startsWith(`${API_PATH}/auth/`) ||
      pathname.startsWith(`${API_PATH}${DATABASES_PATH}/`);
    return isForApps
      ? answerWithCors(req, connection)
      : answer(req, connection);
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
