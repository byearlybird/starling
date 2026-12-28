import { createPage } from "@byearlybird/router/react";
import {
  Button,
  ButtonLink,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  Message,
} from "@byearlybird/ui";
import {
  createAccountKey,
  MIN_PASSWORD_LENGTH,
  type NewAccount,
} from "@byearlybird/starling-client";
import { useState, type FormEvent } from "react";
import { logAndDescribeError } from "../errors";
import { CenteredPage } from "../components/centered-page";
import { RecoveryCode } from "../components/recovery-code";
import { account } from "../sync";

export const signInPage = createPage("/sign-in", { component: SignIn });

function SignIn() {
  return (
    <CenteredPage>
      <SignInForm />
    </CenteredPage>
  );
}

function SignInForm() {
  const [isNewUser, setIsNewUser] = useState(false);
  const { session } = account;
  const [email, setEmail] = useState(
    session.kind === "ended" ? session.user.email : "",
  );
  const [password, setPassword] = useState("");
  /** Made on this device, but not sent until its recovery code is saved. */
  const [newAccount, setNewAccount] = useState<NewAccount | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setIsPending(true);
    setError(null);
    try {
      if (isNewUser) {
        setNewAccount(await createAccountKey({ email, password }));
      } else {
        await account.signIn({ email, password });
      }
    } catch (error) {
      setError(logAndDescribeError(error));
    } finally {
      setIsPending(false);
    }
  }

  function handleToggle() {
    setIsNewUser(!isNewUser);
    setError(null);
  }

  if (newAccount) {
    return (
      <RecoveryCode
        code={newAccount.recoveryCode}
        onSaved={() => account.signUp(email, newAccount)}
        onBack={() => setNewAccount(null)}
      />
    );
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
          minLength={isNewUser ? MIN_PASSWORD_LENGTH : undefined}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <FieldDescription>
          {isNewUser
            ? `At least ${MIN_PASSWORD_LENGTH} characters`
            : "Forgot it? Ask whoever runs this app for a reset link."}
        </FieldDescription>
      </Field>
      {error && <Message tone="danger">{error}</Message>}
      <Button type="submit" disabled={isPending}>
        {action}
      </Button>
      {session.kind === "ended" ? (
        <ButtonLink intent="ghost" href="/">
          Back to todos
        </ButtonLink>
      ) : (
        <Button type="button" intent="ghost" onClick={handleToggle}>
          {isNewUser ? "I already have an account" : "Create an account"}
        </Button>
      )}
    </form>
  );
}
