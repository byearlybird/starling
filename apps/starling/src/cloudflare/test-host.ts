import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import type { TestHost } from "../api/test-host";
import { toDatabase } from "./accounts-database";
import { findAccounts } from "./find-accounts";
import { findSyncedDatabase, userDatabases } from "./user-databases";

export const host: TestHost = {
  fetchStarling: (input, init) => exports.default.fetch(input, init),

  withDatabase: (act) =>
    // The only place where their database can be used.
    runInDurableObject(findAccounts(), (_, { storage }) =>
      act(toDatabase(storage)),
    ),

  userDatabases,

  readStored: (userId, name) =>
    runInDurableObject(
      findSyncedDatabase(userId, name),
      (_, { storage: { kv } }) => {
        const chunks = kv.list<Uint8Array<ArrayBuffer>>({ prefix: "chunk:" });
        return new Blob([...chunks].map(([, bytes]) => bytes)).text();
      },
    ),
};
