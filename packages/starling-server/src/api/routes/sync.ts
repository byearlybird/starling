import { ORPCError } from "@orpc/server";
import { requireSignedInUser } from "../bearer-token";
import { os } from "../orpc";

export const sync = os.sync.handler(async ({ input, context }) => {
  const { params, body } = input;
  // Nothing may come between these two, or the user could be deleted and the sync bring their files back.
  const user = requireSignedInUser(context);
  const result = await context.userDatabases.answerSync(
    user.id,
    params.name,
    body,
  );
  switch (result.kind) {
    case "synced":
      return result.reply;
    case "invalid-request":
      throw new ORPCError("BAD_REQUEST", { message: result.message });
    default:
      return result satisfies never;
  }
});
