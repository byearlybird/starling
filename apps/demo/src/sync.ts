import { createStarlingClient } from "@byearlybird/starling-client";
import { createStarlingHooks } from "@byearlybird/starling-client/react";
import { databases } from "./database";

const starling = createStarlingClient(databases, {
  url: import.meta.env.VITE_STARLING_URL,
  worker: () =>
    new Worker(new URL("./database.worker.ts", import.meta.url), {
      type: "module",
    }),
  // `todos` and `todos-v2` are taken: they hold titles that this client can't decrypt.
  open: { todos: () => "todos-v3" },
});

export const { account } = starling;

export const { useDatabase, useQuery, useSession, useSyncStatus } =
  createStarlingHooks(starling);
