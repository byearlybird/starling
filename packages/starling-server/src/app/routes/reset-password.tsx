import { createPage } from "@byearlybird/router/react";
import {
  Button,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  Message,
} from "@byearlybird/ui";
import {
  createAccountKey,
  MIN_PASSWORD_LENGTH,
  recoverAccountKey,
  type NewAccount,
} from "@starling/account-key";
import { useState, type FormEvent } from "react";
import { CenteredPage } from "../components/centered-page";
import { api } from "../client";
import { RecoveryCode } from "../components/recovery-code";
import { useAction } from "../use-action";

type ResettingUser = {
  secret: string;
  email: string;
  recoveryWrappedKey: string;
};

type Step =
  | { kind: "recover" }
  | { kind: "start-over" }
  | { kind: "save-code"; account: NewAccount }
  | { kind: "done" };

/** Opened by a link from the admin, to replace a forgotten password. */
export const resetPage = createPage({
  loader: readReset,
  component: ResetPassword,
});

/** The secret comes after the `#`, which browsers don't send, so it stays out of server logs. */
async function readReset(): Promise<ResettingUser> {
  const secret = window.location.hash.slice(1);
  return { secret, ...(await api.reset.read({ secret })) };
}

function ResetPassword() {
  const user = resetPage.useData();
  const [step, setStep] = useState<Step>({ kind: "recover" });

  function renderStep() {
    switch (step.kind) {
      case "recover":
        return (
          <RecoverForm
            user={user}
            onRecovered={() => setStep({ kind: "done" })}
            onCodeLost={() => setStep({ kind: "start-over" })}
          />
        );
      case "start-over":
        return (
          <StartOverForm
            email={user.email}
            onCreated={(account) => setStep({ kind: "save-code", account })}
          />
        );
      case "save-code":
        return (
          <RecoveryCode
            code={step.account.recoveryCode}
            onSaved={async () => {
              await api.reset.startOver({
                secret: user.secret,
                keys: step.account.keys,
              });
              setStep({ kind: "done" });
            }}
          />
        );
      case "done":
        return (
          <div className="flex w-full max-w-xs flex-col gap-6">
            <h1 className="page-title">Your password is set</h1>
            <p>Go back to your app and sign in with it.</p>
          </div>
        );
      default:
        return step satisfies never;
    }
  }

  return <CenteredPage>{renderStep()}</CenteredPage>;
}

function RecoverForm({
  user: { secret, email, recoveryWrappedKey },
  onRecovered,
  onCodeLost,
}: {
  user: ResettingUser;
  onRecovered: () => void;
  onCodeLost: () => void;
}) {
  const [recoveryCode, setRecoveryCode] = useState("");
  const [password, setPassword] = useState("");
  const [isCodeWrong, setIsCodeWrong] = useState(false);
  const { error, isPending, run } = useAction();

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setIsCodeWrong(false);
    void run(async () => {
      const keys = await recoverAccountKey({
        recoveryWrappedKey,
        recoveryCode,
        login: { email, password },
      });
      if (!keys) {
        setIsCodeWrong(true);
        return;
      }
      await api.reset.recover({ secret, keys });
      onRecovered();
    });
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex w-full max-w-xs flex-col gap-6"
    >
      <h1 className="page-title">Reset password</h1>
      <p className="break-words">For {email}</p>
      <Field>
        <FieldLabel>Recovery code</FieldLabel>
        <Input
          autoComplete="off"
          required
          value={recoveryCode}
          onChange={(event) => setRecoveryCode(event.target.value)}
        />
        <FieldDescription>
          The one you saved when you made your account. It stays the same.
        </FieldDescription>
      </Field>
      <NewPasswordField password={password} onChange={setPassword} />
      {isCodeWrong && (
        <Message tone="danger">That recovery code is wrong</Message>
      )}
      {error && <Message tone="danger">{error}</Message>}
      <Button type="submit" disabled={isPending}>
        Reset password
      </Button>
      <Button intent="ghost" onClick={onCodeLost}>
        I don’t have my code
      </Button>
    </form>
  );
}

function StartOverForm({
  email,
  onCreated,
}: {
  email: string;
  onCreated: (account: NewAccount) => void;
}) {
  const [password, setPassword] = useState("");
  const { error, isPending, run } = useAction();

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void run(async () =>
      onCreated(await createAccountKey({ email, password })),
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex w-full max-w-xs flex-col gap-6"
    >
      <h1 className="page-title">Start over</h1>
      <p className="break-words">For {email}</p>
      <Message tone="danger">
        This deletes all your synced data. Without your recovery code, nobody
        can get it back.
      </Message>
      <NewPasswordField password={password} onChange={setPassword} />
      {error && <Message tone="danger">{error}</Message>}
      <Button type="submit" disabled={isPending}>
        Continue
      </Button>
    </form>
  );
}

function NewPasswordField({
  password,
  onChange,
}: {
  password: string;
  onChange: (password: string) => void;
}) {
  return (
    <Field>
      <FieldLabel>New password</FieldLabel>
      <Input
        type="password"
        autoComplete="new-password"
        required
        minLength={MIN_PASSWORD_LENGTH}
        value={password}
        onChange={(event) => onChange(event.target.value)}
      />
      <FieldDescription>
        At least {MIN_PASSWORD_LENGTH} characters
      </FieldDescription>
    </Field>
  );
}
