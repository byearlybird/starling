import { implement, ORPCError } from "@orpc/server";
import { contract } from "@starling/contract";
import { invalidToken, readBearerToken } from "../bearer-token";
import type { UserDatabases } from "../user-databases";

export type SyncContext = {
  userDatabases: UserDatabases;
  /** The accounts' `authorizeSync`, wherever the host runs them. */
  authorizeSync: (token: string, name: string) => Promise<string | null>;
  reqHeaders: Headers;
};

export const sync = implement(contract.sync)
  .$context<SyncContext>()
  .handler(async ({ input: { params, body }, context }) => {
    const token = readBearerToken(context.reqHeaders);
    const userId = token && (await context.authorizeSync(token, params.name));
    if (!userId) throw invalidToken();

    const result = await context.userDatabases.answerSync(
      userId,
      params.name,
      body,
    );
    switch (result.kind) {
      case "synced":
        return result.reply;
      case "invalid-request":
        throw new ORPCError("BAD_REQUEST", { message: result.message });
      case "deleted":
        // With its user, and so their tokens.
        throw invalidToken();
      default:
        return result satisfies never;
    }
  });
