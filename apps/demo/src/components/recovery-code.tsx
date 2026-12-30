import { Button, Checkbox, Message } from "@byearlybird/ui";
import { useState, type FormEvent } from "react";
import { useAction } from "../use-action";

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
  const { error, isPending, run } = useAction();

  function handleCopy() {
    void run(() => navigator.clipboard.writeText(code));
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void run(onSaved);
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex w-full max-w-xs flex-col gap-6"
    >
      <h1 className="page-title">Save your recovery code</h1>
      <p>
        If you forget your password, this is the only way to get your todos
        back. Keep it somewhere safe. You won’t see it again.
      </p>
      <code className="rounded-lg border border-border p-4 text-center select-all">
        {code}
      </code>
      <Button intent="secondary" onClick={handleCopy}>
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
