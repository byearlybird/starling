import type { BunRequest } from "bun";
import type { Database } from "bun:sqlite";
import {
  createSessionToken,
  deriveSessionKey,
  isSessionTokenValid,
  secretsMatch,
  SESSION_DURATION_MS,
} from "./admin-session";
import { CREDENTIALS_ERROR, parseCredentials } from "./credentials";
import { errorResponse, readJson } from "./http";
import { rateLimited } from "./rate-limit";
import { createUser, deleteUser, listUsers, type User } from "./user-store";

const SESSION_COOKIE = "admin_session";

export type SessionStatus = { signedIn: boolean };
export type UserList = { users: User[] };

export type AdminRoutesOptions = {
  db: Database;
  adminPassword: string;
  /** Browsers drop Secure cookies on plain HTTP, so this is off in development. */
  secureCookie: boolean;
  /** See `rateLimited`. */
  trustProxy: boolean;
};

/** The API behind the dashboard. Everything but the session needs the admin signed in. */
export function createAdminRoutes({
  db,
  adminPassword,
  secureCookie,
  trustProxy,
}: AdminRoutesOptions) {
  const key = deriveSessionKey(adminPassword);

  function isAdmin(cookies: Bun.CookieMap): boolean {
    const token = cookies.get(SESSION_COOKIE);
    return token !== null && isSessionTokenValid(key, token, Date.now());
  }

  function adminOnly<Path extends string>(
    handler: (req: BunRequest<Path>) => Response | Promise<Response>,
  ) {
    return (req: BunRequest<Path>) =>
      isAdmin(req.cookies)
        ? handler(req)
        : errorResponse(401, "Sign in as the admin");
  }

  return {
    "/api/admin/session": {
      GET(req: BunRequest) {
        return Response.json({
          signedIn: isAdmin(req.cookies),
        } satisfies SessionStatus);
      },

      POST: rateLimited(
        { maxRequests: 10, windowMs: 60 * 1000, trustProxy },
        async (req: BunRequest) => {
          const password = parsePassword(await readJson(req));
          if (password === null)
            return errorResponse(400, "Expected a password");
          if (!secretsMatch(password, adminPassword))
            return errorResponse(401, "Wrong password");

          req.cookies.set(SESSION_COOKIE, createSessionToken(key, Date.now()), {
            httpOnly: true,
            secure: secureCookie,
            sameSite: "strict",
            path: "/",
            maxAge: SESSION_DURATION_MS / 1000,
          });
          return new Response(null, { status: 204 });
        },
      ),

      DELETE(req: BunRequest) {
        req.cookies.delete(SESSION_COOKIE, { path: "/" });
        return new Response(null, { status: 204 });
      },
    },

    "/api/admin/users": {
      GET: adminOnly(() =>
        Response.json({ users: listUsers(db) } satisfies UserList),
      ),

      POST: adminOnly(async (req) => {
        const credentials = parseCredentials(await readJson(req));
        if (!credentials) return errorResponse(400, CREDENTIALS_ERROR);

        const user = await createUser(db, credentials, Date.now());
        if (!user) return errorResponse(409, "That email is already in use");
        return Response.json({ user }, { status: 201 });
      }),
    },

    "/api/admin/users/:id": {
      DELETE: adminOnly<"/api/admin/users/:id">((req) => {
        if (!deleteUser(db, req.params.id))
          return errorResponse(404, "No such user");
        return new Response(null, { status: 204 });
      }),
    },
  };
}

function parsePassword(body: unknown): string | null {
  if (typeof body !== "object" || body === null || !("password" in body))
    return null;
  return typeof body.password === "string" ? body.password : null;
}
