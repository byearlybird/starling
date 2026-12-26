import { Button, Field, FieldError, FieldLabel, Input } from "@byearlybird/ui";
import { useState, type FormEvent } from "react";
import { api, errorMessage } from "./client";

export function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setIsPending(true);
    setError(null);
    try {
      await api.admin.session.create({ password });
      onSignedIn();
    } catch (error) {
      setError(errorMessage(error));
      setIsPending(false);
    }
  }

  return (
    <main className="grid h-full place-items-center p-6">
      <form
        onSubmit={handleSubmit}
        className="flex w-full max-w-xs flex-col gap-6"
      >
        <h1 className="page-title">Sync</h1>
        <Field invalid={error !== null}>
          <FieldLabel>Admin password</FieldLabel>
          <Input
            type="password"
            autoComplete="current-password"
            autoFocus
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          <FieldError match={error !== null}>{error}</FieldError>
        </Field>
        <Button type="submit" disabled={isPending}>
          Sign in
        </Button>
      </form>
    </main>
  );
}
