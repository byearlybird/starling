import { createStarlingClient } from "@byearlybird/starling-client";
import { createStarlingHooks } from "@byearlybird/starling-client/react";
import { databases } from "./database";

const starling = createStarlingClient(databases, {
  app: "demo",
  // Bun fills this in when it bundles the page, and `index.ts` checks that it's set.
  url: process.env.BUN_PUBLIC_STARLING_URL,
  // Served by `index.ts`.
  worker: () => new Worker("/workers/database.worker.js", { type: "module" }),
  // Not `todos`: files of that name hold titles encrypted in a form the client can't read.
  files: { todos: { file: "todos-v2", database: "todos-v2" } },
});

export const { account } = starling;

export const { useDatabase, useQuery, useSession, useSyncStatus } =
  createStarlingHooks(starling);
