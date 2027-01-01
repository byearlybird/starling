import { implement, ORPCError } from "@orpc/server";
import { contract } from "@starling/contract";
import { invalidToken, readBearerToken } from "../bearer-token";
import type { FindSyncedDatabase } from "../synced-database";

export type SyncContext = {
  findSyncedDatabase: FindSyncedDatabase;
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

    const result = await context
      .findSyncedDatabase(userId, params.name)
      .answerSync(body);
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
