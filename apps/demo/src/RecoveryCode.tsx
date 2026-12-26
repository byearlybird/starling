import { Button, Checkbox, Message } from "@byearlybird/ui";
import { useState, type FormEvent } from "react";
import { logAndDescribeError } from "./auth";

/** Shown before the account is made, so no account has a code that its user never saw. */
export function RecoveryCode({
  code,
  onSaved,
  onBack,
}: {
  code: string;
  onSaved: () => Promise<void>;
  onBack: () => void;
}) {
  const [isSaved, setIsSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setIsPending(true);
    setError(null);
    try {
      await onSaved();
    } catch (error) {
      setError(logAndDescribeError(error));
      setIsPending(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex w-full max-w-xs flex-col gap-6"
    >
      <h1 className="page-title">Save your recovery code</h1>
      <p>
        If you forget your password, this is the only way to get your todos back.
        Keep it somewhere safe. You won’t see it again.
      </p>
      <code className="rounded-lg border border-border p-4 text-center select-all">
        {code}
      </code>
      <Button
        intent="secondary"
        onClick={() => void navigator.clipboard.writeText(code)}
      >
        Copy
      </Button>
      <label className="flex items-center gap-3">
        <Checkbox checked={isSaved} onCheckedChange={setIsSaved} />
        I’ve saved my recovery code
      </label>
      {error && <Message tone="danger">{error}</Message>}
      <Button type="submit" disabled={!isSaved || isPending}>
        Create account
      </Button>
      <Button intent="ghost" onClick={onBack}>
        Back
      </Button>
    </form>
  );
}
