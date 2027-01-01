import { createSyncApi, isSyncRequest } from "../api/api";
import { readSettings } from "../settings";
import { findAccounts } from "./find-accounts";
import { userDatabases } from "./user-databases";

export { Accounts } from "./accounts";
export { SyncedDatabase } from "./synced-database";

export default {
  fetch(req: Request, env: Env): Promise<Response> {
    if (!isSyncRequest(req)) return findAccounts().fetch(req);

    const { allowedOrigins } = readSettings(env);
    return createSyncApi({
      allowedOrigins,
      userDatabases,
      authorizeSync: async (token, name) =>
        findAccounts().authorizeSync(token, name),
    })(req);
  },
};
