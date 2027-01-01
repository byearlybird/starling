import { ORPCError } from "@orpc/server";
import { os } from "../orpc";
import { findUserByReset, recoverUser, replaceUser } from "../user-store";

export const reset = os.reset.router({
  read: os.reset.read.handler(({ input, context: { db } }) => {
    const user = findUserByReset(db, input.secret, Date.now());
    if (!user) throw invalidReset();
    return { email: user.email, recoveryWrappedKey: user.recoveryWrappedKey };
  }),

  recover: os.reset.recover.handler(({ input, context: { db } }) => {
    const { secret, keys } = input;
    const isRecovered = recoverUser(db, secret, keys, Date.now());
    if (!isRecovered) throw invalidReset();
  }),

  startOver: os.reset.startOver.handler(({ input, context }) => {
    const { secret, keys } = input;
    const isReplaced = replaceUser(context.db, secret, keys, Date.now());
    if (!isReplaced) throw invalidReset();
    context.deleteLeftDatabasesSoon();
  }),
});

function invalidReset() {
  return new ORPCError("NOT_FOUND", {
    message: "This link has expired or was already used. Ask for a new one.",
  });
}
