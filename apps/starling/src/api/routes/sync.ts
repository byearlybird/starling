import type { SyncReply } from "@byearlybird/starling-db";
import { implement, ORPCError } from "@orpc/server";
import { contract } from "@starling/contract";
import { findAccounts } from "../../find-accounts";
import { invalidToken, readBearerToken } from "../bearer-token";
import { findSyncedDatabase } from "../user-databases";

export const sync = implement(contract.sync)
  .$context<{ reqHeaders: Headers }>()
  .handler(async ({ input: { params, body }, context }) => {
    const token = readBearerToken(context.reqHeaders);
    const userId =
      token && (await findAccounts().authorizeSync(token, params.name));
    if (!userId) throw invalidToken();

    const result = await findSyncedDatabase(userId, params.name).answerSync(
      body,
    );
    switch (result.kind) {
      case "synced":
        // Crossing between objects turns its tuples into arrays, but only in the types.
        return result.reply as SyncReply;
      case "invalid-request":
        throw new ORPCError("BAD_REQUEST", { message: result.message });
      case "deleted":
        // With its user, and so their tokens.
        throw invalidToken();
      default:
        return result satisfies never;
    }
  });
