import type { Database } from "bun:sqlite";
import { CREDENTIALS_ERROR, parseCredentials } from "./credentials";
import { errorResponse, readJson } from "./http";
import { rateLimited } from "./rate-limit";
import {
  createUser,
  findUserByCredentials,
  findUserByToken,
  issueToken,
  revokeToken,
} from "./user-store";

type AuthRoutesOptions = {
  db: Database;
  /** See `rateLimited`. */
  trustProxy: boolean;
};

/** The public API that apps call to sign their users up and in. */
export function createAuthRoutes({ db, trustProxy }: AuthRoutesOptions) {
  return {
    "/api/auth/sign-up": {
      OPTIONS: preflight,
      POST: withCors(
        rateLimited(
          { maxRequests: 20, windowMs: 60 * 60 * 1000, trustProxy },
          async (req) => {
            const credentials = parseCredentials(await readJson(req));
            if (!credentials) return errorResponse(400, CREDENTIALS_ERROR);

            const user = await createUser(db, credentials, Date.now());
            if (!user)
              return errorResponse(409, "That email is already in use");
            return Response.json(
              { user, ...issueToken(db, user.id, Date.now()) },
              { status: 201 },
            );
          },
        ),
      ),
    },

    "/api/auth/sign-in": {
      OPTIONS: preflight,
      POST: withCors(
        rateLimited(
          { maxRequests: 20, windowMs: 60 * 1000, trustProxy },
          async (req) => {
            const credentials = parseCredentials(await readJson(req));
            if (!credentials) return errorResponse(400, CREDENTIALS_ERROR);

            const user = await findUserByCredentials(db, credentials);
            if (!user) return errorResponse(401, "Wrong email or password");
            return Response.json({
              user,
              ...issueToken(db, user.id, Date.now()),
            });
          },
        ),
      ),
    },

    "/api/auth/sign-out": {
      OPTIONS: preflight,
      POST: withCors((req: Request) => {
        const token = readBearerToken(req);
        if (!token)
          return errorResponse(401, "Expected an Authorization: Bearer header");
        revokeToken(db, token);
        return new Response(null, { status: 204 });
      }),
    },

    "/api/auth/user": {
      OPTIONS: preflight,
      GET: withCors((req: Request) => {
        const token = readBearerToken(req);
        const user = token && findUserByToken(db, token, Date.now());
        if (!user)
          return errorResponse(401, "Missing, expired or revoked token");
        return Response.json({ user });
      }),
    },
  };
}

function readBearerToken(req: Request): string | null {
  return (
    req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1] ?? null
  );
}

// Any origin is safe here: these routes ignore cookies, so another site can't
// act as a user without already holding their token.
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Expose-Headers": "Retry-After",
};

function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

function withCors<Args extends unknown[]>(
  handler: (...args: Args) => Response | Promise<Response>,
) {
  return async (...args: Args): Promise<Response> => {
    const response = await handler(...args);
    for (const [name, value] of Object.entries(CORS_HEADERS))
      response.headers.set(name, value);
    return response;
  };
}
