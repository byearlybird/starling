import { oc } from "@orpc/contract";
import type { SyncReply, SyncRequest } from "@byearlybird/starling-db";
import * as z from "zod/mini";
import { DatabaseNameSchema, syncPath } from "./paths";

/**
 * Syncs one of the signed-in user's databases. The first sync creates it. The bodies are
 * StarlingDB's own, and it checks them itself.
 */
export const syncContract = oc
  .route({
    method: "POST",
    path: syncPath("{name}"),
    // Keeps the name apart from the body.
    inputStructure: "detailed",
  })
  .input(
    z.object({
      params: z.object({ name: DatabaseNameSchema }),
      // Another content type can arrive as a file, which StarlingDB can't be given.
      body: z.custom<SyncRequest>(
        (body) => body?.constructor === Object,
        "Expected a JSON body",
      ),
    }),
  )
  .output(z.custom<SyncReply>());
