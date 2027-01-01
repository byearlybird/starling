import { ORPCError } from "@orpc/server";
import type { DbError } from "@byearlybird/starling-db";
import { requireSignedInUser } from "../bearer-token";
import { os } from "../orpc";
import { answerSync } from "../user-databases";

/** Synchronous, so the user can't be deleted between the check and the sync. */
export const sync = os.sync.handler(({ input, context }) => {
  const user = requireSignedInUser(context);
  const { params, body } = input;
  try {
    return answerSync(context.db, user.id, params.name, body, Date.now());
  } catch (error) {
    const { code, message } = error as DbError;
    // Any other code is the server's fault.
    if (code === "invalid" || code === "version") {
      throw new ORPCError("BAD_REQUEST", { message });
    }
    throw error;
  }
});
