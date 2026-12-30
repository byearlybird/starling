import { defineDatabase } from "../src/worker";

export const databases = {
  counters: defineDatabase<{ counters: { count: number } }>()({
    queries: {
      read: (tx, id: string) => tx.get("counters", id)?.count,
    },
    mutators: {
      add: (tx, id: string) => tx.insert("counters", id, { count: 0 }),
      /** Loses a write if another tab's could come between its read and its write. */
      increment(tx, id: string) {
        const count = tx.get("counters", id)?.count ?? 0;
        tx.update("counters", id, { count: count + 1 });
      },
    },
  }),
};
