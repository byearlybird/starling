import { createPage } from "@byearlybird/router/react";
import { Button, Field, FieldError, FieldLabel, Input } from "@byearlybird/ui";
import { useState, type FormEvent } from "react";
import { CenteredPage } from "../components/centered-page";
import { signIn } from "../session-actions";
import { useAction } from "../use-action";

export const signInPage = createPage("/admin/sign-in", { component: SignIn });

function SignIn() {
  const [password, setPassword] = useState("");
  const { error, isPending, run } = useAction();

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void run(() => signIn(password));
  }

  return (
    <CenteredPage>
      <form
        onSubmit={handleSubmit}
        className="flex w-full max-w-xs flex-col gap-6"
      >
        <h1 className="page-title">Starling</h1>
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
    </CenteredPage>
  );
}
