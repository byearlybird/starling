import {
  Button,
  Dialog,
  DialogActions,
  DialogCancel,
  DialogDescription,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
  EmptyState,
  ListRow,
  ListRowContent,
  ListRowDetail,
  ListRowTitle,
  Message,
  ScrollArea,
  ScrollAreaViewport,
} from "@byearlybird/ui";
import { UsersIcon } from "@phosphor-icons/react";
import type { User } from "@sync/contract";
import { useState } from "react";
import { api } from "./client";
import { signOut } from "./session-actions";
import { useAction } from "./use-action";

export function Users({
  data: users,
  refresh,
}: {
  data: User[];
  refresh: () => Promise<void>;
}) {
  const { error, run } = useAction();

  function handleSignOut() {
    void run(signOut);
  }

  function handleChange() {
    void run(refresh);
  }

  return (
    <ScrollArea className="h-full">
      <ScrollAreaViewport>
        <main className="mx-auto flex max-w-2xl flex-col gap-6 px-6 py-10">
          <header className="flex items-center gap-3">
            <h1 className="page-title flex-1">Users</h1>
            <Button intent="ghost" onClick={handleSignOut}>
              Sign out
            </Button>
          </header>

          {error && <Message tone="danger">{error}</Message>}
          {users.length === 0 && (
            <EmptyState
              icon={UsersIcon}
              title="No users yet"
              detail="They show up here once your app signs them up."
            />
          )}
          <ul>
            {users.map((user) => (
              <ListRow key={user.id} render={<li />}>
                <ListRowContent className="select-text">
                  <ListRowTitle>
                    <a href={`/users/${user.id}`} className="underline">
                      {user.email}
                    </a>
                  </ListRowTitle>
                  <ListRowDetail className="text-label">
                    Added {new Date(user.createdAtMs).toLocaleDateString()}
                  </ListRowDetail>
                </ListRowContent>
                <DeleteUserDialog user={user} onDeleted={handleChange} />
              </ListRow>
            ))}
          </ul>
        </main>
      </ScrollAreaViewport>
    </ScrollArea>
  );
}

function DeleteUserDialog({
  user,
  onDeleted,
}: {
  user: User;
  onDeleted: () => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const { error, isPending, run } = useAction();

  function handleDelete() {
    void run(async () => {
      await api.admin.users.delete({ id: user.id });
      setIsOpen(false);
      onDeleted();
    });
  }

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger
        render={
          <Button
            intent="ghost"
            size="sm"
            aria-label={`Delete ${user.email}`}
          />
        }
      >
        Delete
      </DialogTrigger>
      <DialogPopup>
        <DialogTitle>Delete {user.email}?</DialogTitle>
        <DialogDescription>
          They’ll be signed out everywhere, and their files deleted. This can’t be
          undone.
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
