import { createPage } from "@byearlybird/router/react";
import {
  Button,
  ButtonLink,
  Checkbox,
  Dialog,
  DialogActions,
  DialogCancel,
  DialogDescription,
  DialogPopup,
  DialogTitle,
  EmptyState,
  Input,
  ListRow,
  ListRowContent,
  ListRowTitle,
  Message,
  ScrollArea,
  ScrollAreaViewport,
} from "@byearlybird/ui";
import { ListChecksIcon } from "@phosphor-icons/react";
import type { Session } from "@byearlybird/starling-client";
import { useState, type FormEvent } from "react";
import {
  account,
  useDatabase,
  useQuery,
  useSession,
  useSyncStatus,
} from "../sync";
import { useAction } from "../use-action";

export const todosPage = createPage({ component: Todos });

function Todos() {
  const session = useSession();

  // The route's guard is about to replace this page.
  if (session.kind === "signed-out") return null;

  return <TodoList session={session} />;
}

function TodoList({
  session,
}: {
  session: Exclude<Session, { kind: "signed-out" }>;
}) {
  const db = useDatabase("todos");
  const todos = useQuery("todos", "all");
  const syncStatus = useSyncStatus("todos");
  const [isConfirmingSignOut, setIsConfirmingSignOut] = useState(false);
  const { error: actionError, run } = useAction();

  async function handleSignOut() {
    if (await account.hasUnsyncedChanges()) setIsConfirmingSignOut(true);
    else await account.signOut();
  }

  const error =
    todos.status === "error" ? "Couldn’t open your todos." : actionError;

  return (
    <ScrollArea className="h-full">
      <ScrollAreaViewport>
        <main className="mx-auto flex max-w-lg flex-col gap-6 px-6 py-10">
          <header className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <h1 className="page-title">Todos</h1>
              <p
                className="break-words text-label text-text-muted"
                role="status"
              >
                {syncStatus === "offline"
                  ? "Not syncing right now. Changes are saved on this device."
                  : session.user.email}
              </p>
            </div>
            <ButtonLink intent="ghost" href="/account">
              Account
            </ButtonLink>
            <Button intent="ghost" onClick={() => run(handleSignOut)}>
              Sign out
            </Button>
          </header>

          {session.kind === "ended" && (
            <Message tone="danger">
              You’ve been signed out.{" "}
              <a href="/sign-in" className="underline">
                Sign in again
              </a>{" "}
              to sync your todos.
            </Message>
          )}
          <AddTodoForm onAdd={(title) => run(() => db.mutate.add(title))} />
          {error && <Message tone="danger">{error}</Message>}
          {todos.data?.length === 0 && (
            <EmptyState
              icon={ListChecksIcon}
              title="Nothing to do"
              detail="Add a todo, and it shows up everywhere you’re signed in."
            />
          )}
          <ul>
            {todos.data?.map(({ id, values: { title, isDone } }) => (
              <ListRow key={id} render={<li />}>
                <Checkbox
                  aria-label={title}
                  checked={isDone}
                  onCheckedChange={(checked) =>
                    run(() => db.mutate.setDone(id, checked))
                  }
                />
                <ListRowContent>
                  <ListRowTitle
                    className={
                      isDone ? "text-text-muted line-through" : undefined
                    }
                  >
                    {title}
                  </ListRowTitle>
                </ListRowContent>
                <Button
                  intent="ghost"
                  size="sm"
                  aria-label={`Delete ${title}`}
                  onClick={() => run(() => db.mutate.remove(id))}
                >
                  Delete
                </Button>
              </ListRow>
            ))}
          </ul>
          <Dialog
            open={isConfirmingSignOut}
            onOpenChange={setIsConfirmingSignOut}
          >
            <DialogPopup>
              <DialogTitle>Sign out without syncing?</DialogTitle>
              <DialogDescription>
                Signing out deletes the todos on this device, and Starling may
                not have your latest changes.
              </DialogDescription>
              {actionError && <Message tone="danger">{actionError}</Message>}
              <DialogActions>
                <DialogCancel />
                <Button intent="danger" onClick={() => run(account.signOut)}>
                  Sign out
                </Button>
              </DialogActions>
            </DialogPopup>
          </Dialog>
        </main>
      </ScrollAreaViewport>
    </ScrollArea>
  );
}

function AddTodoForm({ onAdd }: { onAdd: (title: string) => void }) {
  const [title, setTitle] = useState("");

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) return;
    onAdd(trimmedTitle);
    setTitle("");
  }

  return (
    <form onSubmit={handleSubmit} className="flex items-center gap-3">
      <Input
        aria-label="New todo"
        placeholder="What needs doing?"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
      />
      <Button type="submit">Add</Button>
    </form>
  );
}
