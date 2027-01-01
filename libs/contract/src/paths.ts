import * as z from "zod/mini";

/** Every path in the contracts is under this one. Starling's cloudflare.config.ts repeats it. */
export const API_PATH = "/api";

export const DATABASES_PATH = "/databases";

export const syncPath = (database: string) =>
  `${DATABASES_PATH}/${database}/sync` as const;

const INVALID_DATABASE_NAME =
  "Expected a database name of 1 to 64 lowercase letters, digits, - or _";

/** Lowercase only, as some file systems would keep `Notes` and `notes` in one file. */
export const DatabaseNameSchema = z
  .string(INVALID_DATABASE_NAME)
  .check(z.regex(/^[a-z0-9_-]{1,64}$/, INVALID_DATABASE_NAME));
