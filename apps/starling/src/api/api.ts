import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { onError, ORPCError, ValidationError } from "@orpc/server";
import { ResponseHeadersPlugin } from "@orpc/server/plugins";
import { API_PATH, DATABASES_PATH } from "@starling/contract";
import type { Settings } from "../settings";
import { deriveSessionKey, findOrCreateSessionSecret } from "./admin-session";
import { withCors } from "./cors";
import type { Database } from "./database";
import type { Context } from "./orpc";
import { createRateLimiter, toClientKey } from "./rate-limit";
import { admin } from "./routes/admin";
import { auth } from "./routes/auth";
import { reset } from "./routes/reset";
import { sync, type SyncContext } from "./routes/sync";
import type { FindSyncedDatabase } from "./synced-database";

const MINUTE_MS = 60 * 1000;

type AccountsApiOptions = Settings & {
  db: Database;
  findSyncedDatabase: FindSyncedDatabase;
  /** The IP address that the rate limits count a request against. */
  readClientAddress: (req: Request) => string | null | undefined;
};

type SyncApiOptions = Pick<Settings, "allowedOrigins"> &
  Omit<SyncContext, "reqHeaders">;

const accountsHandler = new OpenAPIHandler(
  { auth, admin, reset },
  {
    plugins: [new ResponseHeadersPlugin()],
    clientInterceptors: [onError(explainError)],
  },
);

const syncHandler = new OpenAPIHandler(
  { sync },
  { clientInterceptors: [onError(explainError)] },
);

export function createAccountsApi({
  db,
  findSyncedDatabase,
  readClientAddress,
  adminPassword,
  allowedOrigins,
  dashboardName,
}: AccountsApiOptions): (req: Request) => Promise<Response> {
  const shared = {
    db,
    findSyncedDatabase,
    adminPassword,
    adminSessionKey: deriveSessionKey(
      findOrCreateSessionSecret(db),
      adminPassword,
    ),
    dashboardName,
    rateLimiters: {
      signUp: createRateLimiter({ maxRequests: 20, windowMs: 60 * MINUTE_MS }),
      signIn: createRateLimiter({ maxRequests: 20, windowMs: MINUTE_MS }),
      adminSignIn: createRateLimiter({ maxRequests: 10, windowMs: MINUTE_MS }),
    },
  };

  async function answer(req: Request): Promise<Response> {
    const context: Context = {
      ...shared,
      secureCookie: new URL(req.url).hostname !== "localhost",
      clientKey: toClientKey(readClientAddress(req) ?? "unknown"),
      reqHeaders: req.headers,
      resHeaders: new Headers(),
    };
    const { response } = await accountsHandler.handle(req, {
      prefix: API_PATH,
      context,
    });
    return response ?? notFound();
  }
  const answerWithCors = withCors(allowedOrigins, answer);

  return (req) => {
    const { pathname } = new URL(req.url);
    // The rest, as the admin's routes, trust a cookie, so other websites mustn't call them.
    const isForApps = pathname.startsWith(`${API_PATH}/auth/`);
    return isForApps ? answerWithCors(req) : answer(req);
  };
}

/** Which of the two APIs answers. Cloudflare runs them apart. */
export function isSyncRequest(req: Request): boolean {
  const { pathname } = new URL(req.url);
  return pathname.startsWith(`${API_PATH}${DATABASES_PATH}/`);
}

/** Needs the accounts only to say who the token's user is. */
export function createSyncApi({
  allowedOrigins,
  findSyncedDatabase,
  authorizeSync,
}: SyncApiOptions): (req: Request) => Promise<Response> {
  return withCors(allowedOrigins, async (req) => {
    const { response } = await syncHandler.handle(req, {
      prefix: API_PATH,
      context: { findSyncedDatabase, authorizeSync, reqHeaders: req.headers },
    });
    return response ?? notFound();
  });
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
