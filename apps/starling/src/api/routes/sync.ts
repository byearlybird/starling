import { ORPCError } from "@orpc/server";
import type { DbError } from "@byearlybird/starling-db";
import { requireSignedInUser } from "../bearer-token";
import { os } from "../orpc";
import { answerSync } from "../user-databases";

/** Synchronous, so the user can't be deleted between the check and a sync that would bring their files back. */
export const sync = os.sync.handler(({ input, context }) => {
  const user = requireSignedInUser(context);
  const { params, body } = input;
  try {
    return answerSync(context.usersDir, user.id, params.name, body);
  } catch (error) {
    const { code, message } = error as DbError;
    // Any other code is the server's fault.
    if (code === "invalid" || code === "version") {
      throw new ORPCError("BAD_REQUEST", { message });
    }
    throw error;
  }
});
