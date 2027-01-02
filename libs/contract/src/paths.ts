import * as z from "zod/mini";

/** Where a server mounts Starling unless it says otherwise. Every path in the contracts, and the dashboard's, is under its base path. */
export const DEFAULT_BASE_PATH = "/starling";

/** Empty for the root, or a path without a trailing slash. */
export type BasePath = "" | `/${string}`;

export const SYNC_PATH = "/sync";

export const syncPath = (database: string) =>
  `${SYNC_PATH}/${database}` as const;

const INVALID_DATABASE_NAME =
  "Expected a database name of 1 to 64 lowercase letters, digits, - or _";

/** Lowercase only, as some file systems would keep `Notes` and `notes` in one file. */
export const DatabaseNameSchema = z
  .string(INVALID_DATABASE_NAME)
  .check(z.regex(/^[a-z0-9_-]{1,64}$/, INVALID_DATABASE_NAME));
