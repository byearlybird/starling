import { API_PATH, DATABASES_PATH } from "@starling/contract";
import { createSyncApi } from "./api/api";
import { findAccounts } from "./find-accounts";
import { readSettings } from "./settings";

export { Accounts } from "./accounts";
export { SyncedDatabase } from "./synced-database";

export default {
  fetch(req: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(req.url);
    if (!pathname.startsWith(`${API_PATH}${DATABASES_PATH}/`)) {
      return findAccounts().fetch(req);
    }
    const { allowedOrigins } = readSettings({ ...env });
    return createSyncApi(allowedOrigins)(req);
  },
};
