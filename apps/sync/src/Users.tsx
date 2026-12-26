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
  EmptyState,
  Input,
  ListRow,
  ListRowContent,
  ListRowDetail,
  ListRowTitle,
  Message,
  ScrollArea,
  ScrollAreaViewport,
} from "@byearlybird/ui";
import { UsersIcon } from "@phosphor-icons/react";
import { useEffect, useState, type FormEvent } from "react";
import { api, errorMessage } from "./client";
import { MIN_USER_PASSWORD_LENGTH, type User } from "@sync/contract";

export function Users({ onSignedOut }: { onSignedOut: () => void }) {
  const [users, setUsers] = useState<User[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    try {
      const { users } = await api.admin.users.list();
      setUsers(users);
      setError(null);
    } catch (error) {
      setError(errorMessage(error));
    }
  }

  async function handleSignOut() {
    try {
      await api.admin.session.delete();
      onSignedOut();
    } catch (error) {
      setError(errorMessage(error));
    }
  }

  useEffect(() => {
    void reload();
  }, []);

  return (
    <ScrollArea className="h-full">
      <ScrollAreaViewport>
        <main className="mx-auto flex max-w-2xl flex-col gap-6 px-6 py-10">
          <header className="flex items-center gap-3">
            <h1 className="page-title flex-1">Users</h1>
            <Button intent="ghost" onClick={handleSignOut}>
              Sign out
            </Button>
            <AddUserDialog onAdded={reload} />
          </header>

          {error && <Message tone="danger">{error}</Message>}
          {users?.length === 0 && (
            <EmptyState
              icon={UsersIcon}
              title="No users yet"
              detail="Add one here, or have your app sign them up."
            />
          )}
          <ul>
            {users?.map((user) => (
              <ListRow key={user.id} render={<li />}>
                <ListRowContent className="select-text">
                  <ListRowTitle>{user.email}</ListRowTitle>
                  <ListRowDetail className="text-label">
                    Added {new Date(user.createdAtMs).toLocaleDateString()}
                  </ListRowDetail>
                </ListRowContent>
                <DeleteUserDialog user={user} onDeleted={reload} />
              </ListRow>
            ))}
          </ul>
        </main>
      </ScrollAreaViewport>
    </ScrollArea>
  );
}

function AddUserDialog({ onAdded }: { onAdded: () => void }) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger render={<Button />}>Add user</DialogTrigger>
      <DialogPopup>
        <DialogTitle>Add user</DialogTitle>
        <AddUserForm
          onAdded={() => {
            setIsOpen(false);
            onAdded();
          }}
        />
      </DialogPopup>
    </Dialog>
  );
}

/** Kept apart from its dialog, which unmounts it on close and so clears the fields. */
function AddUserForm({ onAdded }: { onAdded: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { error, isPending, run } = useAction();

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      await api.admin.users.create({ email, password });
      onAdded();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-5">
      <Field>
        <FieldLabel>Email</FieldLabel>
        <Input
          type="email"
          autoComplete="off"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </Field>
      <Field>
        <FieldLabel>Password</FieldLabel>
        <Input
          type="password"
          autoComplete="new-password"
          required
          minLength={MIN_USER_PASSWORD_LENGTH}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <FieldDescription>
          At least {MIN_USER_PASSWORD_LENGTH} characters
        </FieldDescription>
      </Field>
      {error && <Message tone="danger">{error}</Message>}
      <DialogActions>
        <DialogCancel />
        <Button type="submit" disabled={isPending}>
          Add user
        </Button>
      </DialogActions>
    </form>
  );
}

function DeleteUserDialog({
  user,
  onDeleted,
}: {
  user: User;
  onDeleted: () => void;
}) {
  const { error, isPending, run } = useAction();

  function handleDelete() {
    void run(async () => {
      await api.admin.users.delete({ id: user.id });
      onDeleted();
    });
  }

  return (
    <Dialog>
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
          They’ll be signed out everywhere. This can’t be undone.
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

function useAction() {
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  async function run(action: () => Promise<void>) {
    setIsPending(true);
    setError(null);
    try {
      await action();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setIsPending(false);
    }
  }

  return { error, isPending, run };
}
