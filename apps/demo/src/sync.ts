import { createStarlingClient } from "@byearlybird/starling-client";
import { createStarlingHooks } from "@byearlybird/starling-client/react";
import { databases } from "./database";

const starling = createStarlingClient(databases, {
  // Bun fills this in when it bundles the page, and `index.ts` checks that it's set.
  url: process.env.BUN_PUBLIC_STARLING_URL,
  // Served by `index.ts`.
  worker: () => new Worker("/workers/database.worker.js", { type: "module" }),
  // `todos` and `todos-v2` are taken: they hold titles that this client can't decrypt.
  files: { todos: { file: "todos-v3", database: "todos-v3" } },
});

export const { account } = starling;

export const { useDatabase, useQuery, useSession, useSyncStatus } =
  createStarlingHooks(starling);
