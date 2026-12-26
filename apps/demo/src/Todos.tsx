import {
  Button,
  Checkbox,
  EmptyState,
  Input,
  ListRow,
  ListRowContent,
  ListRowTitle,
  Message,
  ScrollArea,
  ScrollAreaViewport,
} from "@byearlybird/ui";
import { useStore } from "@nanostores/react";
import { ListChecksIcon } from "@phosphor-icons/react";
import type { User } from "@sync/contract";
import { useState, type FormEvent } from "react";
import { logAndDescribeError, readFieldKey } from "./auth";
import { useDatabase, useQuery, useSyncStatus } from "./database-client";
import { $session, signOut } from "./session";

export function Todos() {
  const session = useStore($session);

  // The route's guard is about to replace this page.
  if (session.kind !== "signed-in") return null;

  return <TodoList user={session.user} />;
}

function TodoList({ user }: { user: User }) {
  // Read once, as signing out clears it while this page is still up.
  const [fieldKey] = useState(readFieldKey);
  const db = useDatabase(["todos", user.id]);
  const todos = useQuery(["todos", user.id], "all", fieldKey);
  const syncStatus = useSyncStatus(["todos", user.id]);
  const [actionError, setActionError] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    setActionError(null);
    try {
      await action();
    } catch (error) {
      setActionError(logAndDescribeError(error));
    }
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
              <p className="break-words text-label text-text-muted" role="status">
                {syncStatus === "offline"
                  ? "Not syncing right now. Changes are saved on this device."
                  : user.email}
              </p>
            </div>
            <Button intent="ghost" onClick={() => run(signOut)}>
              Sign out
            </Button>
          </header>

          <AddTodoForm onAdd={(title) => run(() => db.mutate.add(title, fieldKey))} />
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
                    className={isDone ? "text-text-muted line-through" : undefined}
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
