import { createPage } from "@byearlybird/router/react";
import {
  Button,
  ButtonLink,
  Dialog,
  DialogActions,
  DialogCancel,
  DialogDescription,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  Message,
  ScrollArea,
  ScrollAreaViewport,
} from "@byearlybird/ui";
import { MIN_PASSWORD_LENGTH } from "@byearlybird/starling-client";
import { useState, type FormEvent } from "react";
import { account, useSession } from "../sync";
import { useAction } from "../use-action";

export const accountPage = createPage("/account", { component: Account });

function Account() {
  const session = useSession();

  // The route's guard is about to replace this page.
  if (session.kind === "signed-out") return null;

  const { user } = session;
  return (
    <ScrollArea className="h-full">
      <ScrollAreaViewport>
        <main className="mx-auto flex max-w-lg flex-col gap-10 px-6 py-10">
          <header className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <h1 className="page-title">Account</h1>
              <p className="break-words text-label text-text-muted">
                {user.email}
              </p>
            </div>
            <ButtonLink intent="ghost" href="/">
              Back to todos
            </ButtonLink>
          </header>
          <ChangeEmailForm />
          <ChangePasswordForm />
          <DeleteAccountDialog />
        </main>
      </ScrollAreaViewport>
    </ScrollArea>
  );
}

function ChangeEmailForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isChanged, setIsChanged] = useState(false);
  const { error, isPending, run } = useAction();

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setIsChanged(false);
    void run(async () => {
      await account.changeLogin({ currentPassword: password, email });
      setEmail("");
      setPassword("");
      setIsChanged(true);
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6">
      <h2 className="text-heading">Change email</h2>
      <Field>
        <FieldLabel>New email</FieldLabel>
        <Input
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </Field>
      <CurrentPasswordField password={password} onChange={setPassword} />
      {error && <Message tone="danger">{error}</Message>}
      {isChanged && (
        <Message tone="muted">
          Email changed. Sign in again on your other devices.
        </Message>
      )}
      <Button type="submit" disabled={isPending}>
        Change email
      </Button>
    </form>
  );
}

function ChangePasswordForm() {
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [isChanged, setIsChanged] = useState(false);
  const { error, isPending, run } = useAction();

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setIsChanged(false);
    void run(async () => {
      await account.changeLogin({
        currentPassword: password,
        password: newPassword,
      });
      setPassword("");
      setNewPassword("");
      setIsChanged(true);
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6">
      <h2 className="text-heading">Change password</h2>
      <CurrentPasswordField password={password} onChange={setPassword} />
      <Field>
        <FieldLabel>New password</FieldLabel>
        <Input
          type="password"
          autoComplete="new-password"
          required
          minLength={MIN_PASSWORD_LENGTH}
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
        />
        <FieldDescription>
          At least {MIN_PASSWORD_LENGTH} characters. Your recovery code stays the
          same.
        </FieldDescription>
      </Field>
      {error && <Message tone="danger">{error}</Message>}
      {isChanged && (
        <Message tone="muted">
          Password changed. Sign in again on your other devices.
        </Message>
      )}
      <Button type="submit" disabled={isPending}>
        Change password
      </Button>
    </form>
  );
}

function DeleteAccountDialog() {
  return (
    <Dialog>
      <DialogTrigger render={<Button intent="outline-danger" />}>
        Delete account
      </DialogTrigger>
      <DialogPopup>
        <DialogTitle>Delete your account?</DialogTitle>
        <DialogDescription>
          This deletes your synced data in every app that shares this account,
          not only your todos. It can’t be undone.
        </DialogDescription>
        <DeleteAccountForm />
      </DialogPopup>
    </Dialog>
  );
}

/** Kept apart from its dialog, which unmounts it on close and so clears the password. */
function DeleteAccountForm() {
  const [password, setPassword] = useState("");
  const { error, isPending, run } = useAction();

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void run(() => account.deleteAccount(password));
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6">
      <CurrentPasswordField password={password} onChange={setPassword} />
      {error && <Message tone="danger">{error}</Message>}
      <DialogActions>
        <DialogCancel />
        <Button type="submit" intent="danger" disabled={isPending}>
          Delete account
        </Button>
      </DialogActions>
    </form>
  );
}

function CurrentPasswordField({
  password,
  onChange,
}: {
  password: string;
  onChange: (password: string) => void;
}) {
  return (
    <Field>
      <FieldLabel>Current password</FieldLabel>
      <Input
        type="password"
        autoComplete="current-password"
        required
        value={password}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}
