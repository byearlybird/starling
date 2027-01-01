import {
  Button,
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
} from "@byearlybird/ui";
import type { Reset, User } from "@starling/contract";
import { useState } from "react";
import { api } from "../client";
import { router } from "../router";
import { useAction } from "../use-action";

export function ResetPasswordDialog({ user }: { user: User }) {
  return (
    <Dialog>
      <DialogTrigger render={<Button intent="secondary" size="sm" />}>
        Reset password
      </DialogTrigger>
      <DialogPopup>
        <DialogTitle>Reset password of {user.email}?</DialogTitle>
        <CreateReset user={user} />
      </DialogPopup>
    </Dialog>
  );
}

/** Kept apart from its dialog, which unmounts it on close and so clears it. */
function CreateReset({ user }: { user: User }) {
  const [reset, setReset] = useState<Reset | null>(null);
  const { error, isPending, run } = useAction();

  function handleCreate() {
    void run(async () => {
      const created = await api.admin.users.createReset({ id: user.id });
      setReset(created.reset);
    });
  }

  if (reset) return <ResetLink reset={reset} />;

  return (
    <>
      <DialogDescription>
        You’ll get a link to send them. They need their recovery code to keep
        their data. Their password works until they use the link.
      </DialogDescription>
      {error && <Message tone="danger">{error}</Message>}
      <DialogActions>
        <DialogCancel />
        <Button disabled={isPending} onClick={handleCreate}>
          Create link
        </Button>
      </DialogActions>
    </>
  );
}

function ResetLink({ reset }: { reset: Reset }) {
  const { error, run } = useAction();
  const url = `${window.location.origin}${router.href("/auth/reset")}#${reset.secret}`;
  const expiresAt = new Date(reset.expiresAtMs).toLocaleTimeString([], {
    timeStyle: "short",
  });

  function handleCopy() {
    void run(() => navigator.clipboard.writeText(url));
  }

  return (
    <div className="mt-4 flex flex-col gap-5">
      <Field>
        <FieldLabel>Link to send them</FieldLabel>
        <Input readOnly value={url} />
        <FieldDescription>
          Works once, until {expiresAt}. You won’t see it again, but you can
          make another with Reset password.
        </FieldDescription>
      </Field>
      {error && <Message tone="danger">{error}</Message>}
      <Button onClick={handleCopy}>Copy link</Button>
    </div>
  );
}
