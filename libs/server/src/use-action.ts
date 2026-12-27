import { useState } from "react";
import { describeError, logUnexpectedError } from "./client";

type Action = {
  error: string | null;
  isPending: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};

/** Tracks whether an action is running, and why it last failed. */
export function useAction(): Action {
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  async function run(action: () => Promise<void>) {
    setIsPending(true);
    setError(null);
    try {
      await action();
    } catch (error) {
      logUnexpectedError(error);
      setError(describeError(error));
    } finally {
      setIsPending(false);
    }
  }

  return { error, isPending, run };
}
