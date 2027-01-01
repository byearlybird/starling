import * as z from "zod/mini";

/** Where a server mounts Starling. Every path in the contracts, and the dashboard's, is under it. */
export const BASE_PATH = "/starling";

export const SYNC_PATH = "/sync";

export const syncPath = (database: string) =>
  `${SYNC_PATH}/${database}` as const;

const INVALID_DATABASE_NAME =
  "Expected a database name of 1 to 64 lowercase letters, digits, - or _";

/** Lowercase only, as some file systems would keep `Notes` and `notes` in one file. */
export const DatabaseNameSchema = z
  .string(INVALID_DATABASE_NAME)
  .check(z.regex(/^[a-z0-9_-]{1,64}$/, INVALID_DATABASE_NAME));
