import { ORPCError } from "@orpc/server";
import { os } from "../orpc";
import { deleteUserDatabases } from "../user-databases";
import { findUserByReset, recoverUser, replaceUser } from "../user-store";

export const reset = os.reset.router({
  read: os.reset.read.handler(({ input, context: { db } }) => {
    const user = findUserByReset(db, input.secret, Date.now());
    if (!user) throw invalidReset();
    return { email: user.email, recoveryWrappedKey: user.recoveryWrappedKey };
  }),

  recover: os.reset.recover.handler(async ({ input, context: { db } }) => {
    const { secret, keys } = input;
    const isRecovered = await recoverUser(db, secret, keys, Date.now());
    if (!isRecovered) throw invalidReset();
  }),

  startOver: os.reset.startOver.handler(
    async ({ input, context: { db, usersDir } }) => {
      const { secret, keys } = input;
      const oldUserId = await replaceUser(db, secret, keys, Date.now());
      if (!oldUserId) throw invalidReset();
      // After their tokens are revoked, so a sync can't bring the databases back.
      deleteUserDatabases(usersDir, oldUserId);
    },
  ),
});

function invalidReset() {
  return new ORPCError("NOT_FOUND", {
    message: "This link has expired or was already used. Ask for a new one.",
  });
}
