import { defineDatabase } from "@byearlybird/starling-client/worker";

type Todo = { title: string; isDone: boolean; createdAtMs: number };

/** Imported by the page and by `database.worker.ts`, which runs these functions. */
export const databases = {
  todos: defineDatabase<{ todos: Todo }>()({
    // Starling can read the rest.
    privateFields: { todos: ["title"] },
    queries: {
      all: (tx) => tx.query("todos", { orderBy: { createdAtMs: "asc" } }),
    },
    mutators: {
      add: (tx, title: string) =>
        tx.insert("todos", crypto.randomUUID(), {
          title,
          isDone: false,
          createdAtMs: Date.now(),
        }),
      setDone: (tx, id: string, isDone: boolean) =>
        tx.update("todos", id, { isDone }),
      remove: (tx, id: string) => tx.delete("todos", id),
    },
  }),
};
