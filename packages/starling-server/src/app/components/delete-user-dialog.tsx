import {
  Button,
  Dialog,
  DialogActions,
  DialogCancel,
  DialogDescription,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
  Message,
} from "@byearlybird/ui";
import type { User } from "@starling/contract";
import { api } from "../client";
import { router } from "../router";
import { useAction } from "../use-action";

export function DeleteUserDialog({ user }: { user: User }) {
  const { error, isPending, run } = useAction();

  function handleDelete() {
    void run(async () => {
      await api.admin.users.delete({ id: user.id });
      // Loads the dashboard afresh, as this page and the list of users both still show the user.
      window.location.assign(router.href("/admin"));
    });
  }

  return (
    <Dialog>
      <DialogTrigger render={<Button intent="outline-danger" size="sm" />}>
        Delete user
      </DialogTrigger>
      <DialogPopup>
        <DialogTitle>Delete {user.email}?</DialogTitle>
        <DialogDescription>
          They’ll be signed out everywhere, and their databases deleted. This
          can’t be undone.
        </DialogDescription>
        {error && <Message tone="danger">{error}</Message>}
        <DialogActions>
          <DialogCancel />
          <Button intent="danger" disabled={isPending} onClick={handleDelete}>
            Delete user
          </Button>
        </DialogActions>
      </DialogPopup>
    </Dialog>
  );
}
