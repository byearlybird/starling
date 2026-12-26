import { Button, Field, FieldError, FieldLabel, Input } from "@byearlybird/ui";
import { useState, type FormEvent } from "react";
import { api } from "./client";
import { useAction } from "./use-action";

export function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [password, setPassword] = useState("");
  const { error, isPending, run } = useAction();

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      await api.admin.session.create({ password });
      onSignedIn();
    });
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
