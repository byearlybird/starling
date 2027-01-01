import { ORPCError } from "@orpc/server";
import { deleteCookie, getCookie, setCookie } from "@orpc/server/helpers";
import type { User } from "@starling/contract";
import {
  createSessionToken,
  isSessionTokenValid,
  secretsMatch,
  SESSION_DURATION_MS,
} from "../admin-session";
import type { Database } from "../database";
import { os, rateLimited, type Context } from "../orpc";
import { listUserDatabases } from "../user-databases";
import { createReset, deleteUser, findUser, listUsers } from "../user-store";

const SESSION_COOKIE = "admin_session";

const adminOnly = os.middleware(({ context, next }) => {
  if (!isAdmin(context)) {
    throw new ORPCError("UNAUTHORIZED", { message: "Sign in as the admin" });
  }
  return next();
});

export const admin = os.admin.router({
  dashboardName: {
    read: os.admin.dashboardName.read.handler(({ context }) => ({
      name: context.dashboardName,
    })),
  },

  session: {
    read: os.admin.session.read.handler(({ context }) => ({
      signedIn: isAdmin(context),
    })),

    create: os.admin.session.create
      .use(rateLimited("adminSignIn"))
      .handler(({ input, context }) => {
        if (!secretsMatch(input.password, context.adminPassword)) {
          throw new ORPCError("UNAUTHORIZED", { message: "Wrong password" });
        }
        const token = createSessionToken(context.adminSessionKey, Date.now());
        setCookie(context.resHeaders, SESSION_COOKIE, token, {
          httpOnly: true,
          secure: context.secureCookie,
          sameSite: "strict",
          path: "/",
          maxAge: SESSION_DURATION_MS / 1000,
        });
      }),

    delete: os.admin.session.delete.handler(({ context }) => {
      deleteCookie(context.resHeaders, SESSION_COOKIE, { path: "/" });
    }),
  },

  users: os.admin.users.use(adminOnly).router({
    list: os.admin.users.list.handler(({ context }) => ({
      users: listUsers(context.db),
    })),

    createReset: os.admin.users.createReset.handler(({ input, context }) => {
      const user = requireUser(context.db, input.id);
      return { reset: createReset(context.db, user.id, Date.now()) };
    }),

    delete: os.admin.users.delete.handler(({ input, context }) => {
      const user = requireUser(context.db, input.id);
      deleteUser(context.db, user.id);
    }),

    read: os.admin.users.read.handler(async ({ input, context }) => {
      const { db, findSyncedDatabase } = context;
      const user = requireUser(db, input.id);
      const databases = await listUserDatabases(
        db,
        findSyncedDatabase,
        user.id,
      );
      const name = input.database ?? databases[0]?.name;
      if (name === undefined) return { user, databases, openDatabase: null };

      const isListed = databases.some((database) => database.name === name);
      const collections = isListed
        ? await findSyncedDatabase(user.id, name).readCollections()
        : null;
      if (!collections) {
        throw new ORPCError("NOT_FOUND", { message: "No such database" });
      }
      return { user, databases, openDatabase: { name, collections } };
    }),
  }),
});

function requireUser(db: Database, userId: string): User {
  const user = findUser(db, userId);
  if (!user) throw new ORPCError("NOT_FOUND", { message: "No such user" });
  return user;
}

function isAdmin({ reqHeaders, adminSessionKey }: Context): boolean {
  const token = getCookie(reqHeaders, SESSION_COOKIE);
  return (
    token !== undefined &&
    isSessionTokenValid(adminSessionKey, token, Date.now())
  );
}
