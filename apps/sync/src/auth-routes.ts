import { ORPCError } from "@orpc/server";
import { readBearerToken } from "./bearer-token";
import { os, rateLimited } from "./orpc";
import { deleteUserDatabases } from "./user-databases";
import {
  changeCredentials,
  createUser,
  deleteUser,
  findUserByToken,
  issueToken,
  revokeToken,
  startSession,
  withVerifiedUser,
} from "./user-store";

export const auth = os.auth.router({
  signUp: os.auth.signUp
    .use(rateLimited("signUp"))
    .handler(async ({ input, context: { db }, errors }) => {
      const user = await createUser(db, input, Date.now());
      if (!user) throw errors.EMAIL_TAKEN();
      const { wrappedKey } = input;
      return { user, wrappedKey, ...issueToken(db, user.id, Date.now()) };
    }),

  signIn: os.auth.signIn
    .use(rateLimited("signIn"))
    .handler(async ({ input, context: { db } }) => {
      const session = await startSession(db, input, Date.now());
      if (!session) throw wrongCredentials();
      return session;
    }),

  signOut: os.auth.signOut.handler(({ context: { db, reqHeaders } }) => {
    const token = readBearerToken(reqHeaders);
    if (!token) {
      throw new ORPCError("UNAUTHORIZED", {
        message: "Expected an Authorization: Bearer header",
      });
    }
    revokeToken(db, token);
  }),

  user: os.auth.user.handler(({ context: { db, reqHeaders } }) => {
    const token = readBearerToken(reqHeaders);
    const user = token && findUserByToken(db, token, Date.now());
    if (!user) {
      throw new ORPCError("UNAUTHORIZED", {
        message: "Missing, expired or revoked token",
      });
    }
    return { user };
  }),

  // Both share sign-in's limit, so they give no more guesses at a password.
  changeCredentials: os.auth.changeCredentials
    .use(rateLimited("signIn"))
    .handler(async ({ input, context: { db }, errors }) => {
      const result = await changeCredentials(db, input, Date.now());
      switch (result.kind) {
        case "changed":
          return result.session;
        case "wrong-credentials":
          throw wrongCredentials();
        case "email-taken":
          throw errors.EMAIL_TAKEN();
        default:
          return result satisfies never;
      }
    }),

  deleteAccount: os.auth.deleteAccount
    .use(rateLimited("signIn"))
    .handler(async ({ input, context: { db, usersDir } }) => {
      const isDeleted = await withVerifiedUser(db, input, ({ user }) => {
        // Databases first, so that if they can't be deleted, the user is still there to try again.
        deleteUserDatabases(usersDir, user.id);
        deleteUser(db, user.id);
        return true;
      });
      if (!isDeleted) throw wrongCredentials();
    }),
});

function wrongCredentials() {
  return new ORPCError("UNAUTHORIZED", { message: "Wrong email or password" });
}
