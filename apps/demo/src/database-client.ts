import { createHooks } from "@starlingdb/react";
import { createClient } from "@starlingdb/worker";
import { API_PATH } from "@sync/contract";
import { readAuthHeaders, SYNC_URL } from "./auth";
import { databases } from "./database";

const client = createClient(databases, {
  // Served by `index.ts`.
  worker: () => new Worker("/workers/database.worker.js", { type: "module" }),
  open: {
    // A file for each user, so accounts that share a browser don't share todos.
    todos: (userId: string) => ({
      file: `todos-${userId}.starling`,
      sync: {
        url: new URL(`${API_PATH}/databases/todos/sync`, SYNC_URL).href,
        headers: readAuthHeaders(),
        pollMs: 5000,
      },
    }),
  },
});

export const { useDatabase, useQuery, useSyncStatus } = createHooks(client, {
  // A database keeps the token it was opened with. By default it stays open for a second after its
  // page closes, so signing out and quickly back in would sync with the revoked one.
  keepMs: 0,
});

/** Only this browser's copy. Opened and destroyed at once, it never syncs. */
export function deleteLocalTodos(userId: string): Promise<void> {
  return client.open("todos", userId).destroy();
}
