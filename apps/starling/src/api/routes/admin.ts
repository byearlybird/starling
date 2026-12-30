import type { Database } from "bun:sqlite";
import { ORPCError } from "@orpc/server";
import type { User } from "@starling/contract";
import {
  createSessionToken,
  isSessionTokenValid,
  secretsMatch,
  SESSION_DURATION_MS,
} from "../admin-session";
import { deleteAccount } from "../delete-account";
import { os, rateLimited, type Context } from "../orpc";
import { listUserDatabases, readUserDatabase } from "../user-databases";
import { createReset, findUser, listUsers } from "../user-store";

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
        context.cookies.set(SESSION_COOKIE, token, {
          httpOnly: true,
          secure: context.secureCookie,
          sameSite: "strict",
          path: "/",
          maxAge: SESSION_DURATION_MS / 1000,
        });
      }),

    delete: os.admin.session.delete.handler(({ context }) => {
      context.cookies.delete(SESSION_COOKIE, { path: "/" });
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
      deleteAccount(context.db, context.usersDir, user.id);
    }),

    read: os.admin.users.read.handler(
      ({ input, context: { db, usersDir } }) => {
        const user = requireUser(db, input.id);
        const databases = listUserDatabases(usersDir, user.id);
        const name = input.database ?? databases[0]?.name;
        if (name === undefined) return { user, databases, openDatabase: null };

        const collections = readUserDatabase(usersDir, user.id, name);
        if (!collections) {
          throw new ORPCError("NOT_FOUND", { message: "No such database" });
        }
        return { user, databases, openDatabase: { name, collections } };
      },
    ),
  }),
});

function requireUser(db: Database, userId: string): User {
  const user = findUser(db, userId);
  if (!user) throw new ORPCError("NOT_FOUND", { message: "No such user" });
  return user;
}

function isAdmin({ cookies, adminSessionKey }: Context): boolean {
  const token = cookies.get(SESSION_COOKIE);
  return (
    token !== null && isSessionTokenValid(adminSessionKey, token, Date.now())
  );
}
