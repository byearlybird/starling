/** Every path in the contracts is under this one. */
export const API_PATH = "/api";

export const DATABASES_PATH = "/databases";

export const syncPath = (database: string) =>
  `${DATABASES_PATH}/${database}/sync` as const;
