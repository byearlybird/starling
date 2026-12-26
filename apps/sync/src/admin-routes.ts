import { ORPCError } from "@orpc/server";
import type { User } from "@sync/contract";
import {
  createSessionToken,
  isSessionTokenValid,
  secretsMatch,
  SESSION_DURATION_MS,
} from "./admin-session";
import { os, rateLimited, type Context } from "./orpc";
import { deleteUserFiles, listUserFiles, readUserFile } from "./user-files";
import { createUser, deleteUser, findUser, listUsers } from "./user-store";

const SESSION_COOKIE = "admin_session";

const adminOnly = os.middleware(({ context, next }) => {
  if (!isAdmin(context)) {
    throw new ORPCError("UNAUTHORIZED", { message: "Sign in as the admin" });
  }
  return next();
});

export const admin = os.admin.router({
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

    create: os.admin.users.create.handler(
      async ({ input, context, errors }) => {
        const user = await createUser(context.db, input, Date.now());
        if (!user) throw errors.EMAIL_TAKEN();
        return { user };
      },
    ),

    delete: os.admin.users.delete.handler(({ input, context }) => {
      const user = requireUser(context, input.id);
      // Files first, so that if they can't be deleted, the user is still there to try again.
      deleteUserFiles(context.filesDir, user.id);
      deleteUser(context.db, user.id);
    }),

    files: os.admin.users.files.handler(({ input, context }) => {
      const user = requireUser(context, input.id);
      return { user, files: listUserFiles(context.filesDir, user.id) };
    }),

    file: os.admin.users.file.handler(({ input, context }) => {
      const user = requireUser(context, input.id);
      const collections = readUserFile(context.filesDir, user.id, input.name);
      if (!collections) {
        throw new ORPCError("NOT_FOUND", { message: "No such file" });
      }
      return { user, name: input.name, collections };
    }),
  }),
});

function requireUser({ db }: Context, userId: string): User {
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
