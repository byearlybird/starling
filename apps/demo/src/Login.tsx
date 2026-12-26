import {
  Button,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  Message,
} from "@byearlybird/ui";
import { MIN_USER_PASSWORD_LENGTH, type User } from "@sync/contract";
import { useState, type FormEvent } from "react";
import { logAndDescribeError, signIn, signUp } from "./auth";

export function Login({ onSignedIn }: { onSignedIn: (user: User) => void }) {
  const [isNewUser, setIsNewUser] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setIsPending(true);
    setError(null);
    try {
      const submit = isNewUser ? signUp : signIn;
      onSignedIn(await submit({ email, password }));
    } catch (error) {
      setError(logAndDescribeError(error));
      setIsPending(false);
    }
  }

  function handleToggle() {
    setIsNewUser(!isNewUser);
    setError(null);
  }

  const action = isNewUser ? "Create account" : "Sign in";

  return (
    <form
      onSubmit={handleSubmit}
      className="flex w-full max-w-xs flex-col gap-6"
    >
      <h1 className="page-title">{action}</h1>
      <Field>
        <FieldLabel>Email</FieldLabel>
        <Input
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </Field>
      <Field>
        <FieldLabel>Password</FieldLabel>
        <Input
          type="password"
          autoComplete={isNewUser ? "new-password" : "current-password"}
          required
          minLength={isNewUser ? MIN_USER_PASSWORD_LENGTH : undefined}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        {isNewUser && (
          <FieldDescription>
            At least {MIN_USER_PASSWORD_LENGTH} characters
          </FieldDescription>
        )}
      </Field>
      {error && <Message tone="danger">{error}</Message>}
      <Button type="submit" disabled={isPending}>
        {action}
      </Button>
      <Button type="button" intent="ghost" onClick={handleToggle}>
        {isNewUser ? "I already have an account" : "Create an account"}
      </Button>
    </form>
  );
}
