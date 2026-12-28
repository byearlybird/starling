import { defineDatabase } from "@byearlybird/starling-client/worker";
import { decryptText, encryptText } from "@byearlybird/starling-client/fields";

/** The title is stored encrypted, with the `fieldKey` of the account that `sync.ts` opens. Starling can read the rest. */
type Todo = { title: string; isDone: boolean; createdAtMs: number };

/** Imported by the page and by `database.worker.ts`, which runs these functions. */
export const databases = {
  todos: defineDatabase<{ todos: Todo }>()({
    queries: {
      all: (tx, fieldKey: string) =>
        tx
          .query("todos", { orderBy: { createdAtMs: "asc" } })
          .map(({ id, values }) => ({
            id,
            values: {
              ...values,
              title: decryptText(values.title, { fieldKey, place: titleOf(id) }),
            },
          })),
    },
    mutators: {
      add: (tx, title: string, fieldKey: string) => {
        const id = crypto.randomUUID();
        tx.insert("todos", id, {
          title: encryptText(title, { fieldKey, place: titleOf(id) }),
          isDone: false,
          createdAtMs: Date.now(),
        });
      },
      setDone: (tx, id: string, isDone: boolean) =>
        tx.update("todos", id, { isDone }),
      remove: (tx, id: string) => tx.delete("todos", id),
    },
  }),
};

function titleOf(todoId: string): string {
  return `todos/${todoId}/title`;
}
