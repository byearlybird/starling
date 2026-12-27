import { createHooks } from "@byearlybird/starling-client/react";
import { createClient } from "@byearlybird/starling-client/worker";
import { connect, type DataTarget } from "@byearlybird/starling-client";
import { atom } from "nanostores";
import { databases } from "./database";

const connection = connect({
  app: "demo",
  // Bun fills this in when it bundles the page, and `index.ts` checks that it's set.
  url: process.env.BUN_PUBLIC_SYNC_URL!,
});

const client = createClient(databases, {
  // Served by `index.ts`.
  worker: () => new Worker("/workers/database.worker.js", { type: "module" }),
  fetch: connection.fetch,
  open: {
    todos: (target: DataTarget) =>
      connection.openOptions(target, { file: "todos", database: "todos" }),
  },
});

export const account = connection.openAccount({
  open: (target) => client.open("todos", target),
});

export const $session = atom(account.session);
account.subscribe(() => $session.set(account.session));

export const { useDatabase, useQuery, useSyncStatus } = createHooks(client);
