import { oc } from "@orpc/contract";
import type { SyncReply, SyncRequest } from "@byearlybird/starling-db";
import * as z from "zod/mini";
import { syncPath } from "./paths";

const INVALID_DATABASE_NAME =
  "Expected a database name of 1 to 64 lowercase letters, digits, - or _";

/** Lowercase only, as some file systems would keep `Notes` and `notes` in one file. */
const DatabaseNameSchema = z
  .string(INVALID_DATABASE_NAME)
  .check(z.regex(/^[a-z0-9_-]{1,64}$/, INVALID_DATABASE_NAME));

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
      body: z.custom<SyncRequest>(),
    }),
  )
  .output(z.custom<SyncReply>());
