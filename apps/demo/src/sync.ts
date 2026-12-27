import { createStarlingClient } from "@byearlybird/starling-client";
import { createStarlingHooks } from "@byearlybird/starling-client/react";
import { databases } from "./database";

// Syncs with the server this page came from: `index.ts` serves Sync beside it.
const starling = createStarlingClient(databases, {
  app: "demo",
  // Served by `index.ts`.
  worker: () => new Worker("/workers/database.worker.js", { type: "module" }),
});

export const { account } = starling;

export const { useDatabase, useQuery, useSession, useSyncStatus } =
  createStarlingHooks(starling);
