import {
  Button,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  Message,
} from "@byearlybird/ui";
import { createAccountKey, MIN_PASSWORD_LENGTH } from "@sync/account-key";
import { useState, type FormEvent } from "react";
import { CenteredPage } from "./CenteredPage";
import { api } from "./client";
import { useAction } from "./use-action";

type ResettingUser = { secret: string; email: string };

/** Kept after the `#`, which browsers don't send, so it stays out of server logs. */
export async function readReset(): Promise<ResettingUser> {
  const secret = window.location.hash.slice(1);
  return { secret, ...(await api.reset.read({ secret })) };
}

/** Opened by a link from the admin, to replace a forgotten password. */
export function ResetPassword({
  data: { secret, email },
}: {
  data: ResettingUser;
}) {
  const [isDone, setIsDone] = useState(false);

  return (
    <CenteredPage>
      {isDone ? (
        <div className="flex w-full max-w-xs flex-col gap-6">
          <h1 className="page-title">Your password is set</h1>
          <p>Go back to your app and sign in with it.</p>
        </div>
      ) : (
        <StartOverForm
          secret={secret}
          email={email}
          onDone={() => setIsDone(true)}
        />
      )}
    </CenteredPage>
  );
}

function StartOverForm({
  secret,
  email,
  onDone,
}: {
  secret: string;
  email: string;
  onDone: () => void;
}) {
  const [password, setPassword] = useState("");
  const { error, isPending, run } = useAction();

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const { keys } = await createAccountKey({ email, password });
      await api.reset.startOver({ secret, keys });
      onDone();
    });
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex w-full max-w-xs flex-col gap-6"
    >
      <h1 className="page-title">Start over</h1>
      <p className="break-words">For {email}</p>
      <Message tone="danger">
        This deletes all your synced data, in every app. Without your old
        password, nobody can get it back.
      </Message>
      <Field>
        <FieldLabel>New password</FieldLabel>
        <Input
          type="password"
          autoComplete="new-password"
          required
          minLength={MIN_PASSWORD_LENGTH}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <FieldDescription>
          At least {MIN_PASSWORD_LENGTH} characters
        </FieldDescription>
      </Field>
      {error && <Message tone="danger">{error}</Message>}
      <Button type="submit" disabled={isPending}>
        Start over
      </Button>
    </form>
  );
}
