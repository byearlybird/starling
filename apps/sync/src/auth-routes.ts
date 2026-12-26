import { ORPCError } from "@orpc/server";
import { os, rateLimited } from "./orpc";
import {
  createUser,
  findUserByCredentials,
  findUserByToken,
  issueToken,
  revokeToken,
} from "./user-store";

export const auth = os.auth.router({
  signUp: os.auth.signUp
    .use(rateLimited("signUp"))
    .handler(async ({ input, context: { db }, errors }) => {
      const user = await createUser(db, input, Date.now());
      if (!user) throw errors.EMAIL_TAKEN();
      return { user, ...issueToken(db, user.id, Date.now()) };
    }),

  signIn: os.auth.signIn
    .use(rateLimited("signIn"))
    .handler(async ({ input, context: { db } }) => {
      const user = await findUserByCredentials(db, input);
      if (!user) {
        throw new ORPCError("UNAUTHORIZED", {
          message: "Wrong email or password",
        });
      }
      return { user, ...issueToken(db, user.id, Date.now()) };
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
});

function readBearerToken(headers: Headers): string | null {
  return headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1] ?? null;
}
