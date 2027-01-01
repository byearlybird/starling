import { ORPCError } from "@orpc/server";
import { invalidToken, requireSignedInUser } from "../bearer-token";
import { os } from "../orpc";

export const sync = os.sync.handler(
  async ({ input: { params, body }, context }) => {
    // No `await` between these, or the user could be deleted and the sync bring their files back.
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
      case "deleted":
        throw invalidToken();
      default:
        return result satisfies never;
    }
  },
);
