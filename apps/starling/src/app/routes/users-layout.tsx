import { createLayout } from "@byearlybird/router/react";
import {
  Button,
  EmptyState,
  Input,
  InputGroup,
  InputIcon,
  Message,
  ScrollArea,
  ScrollAreaViewport,
  SidebarNav,
  SidebarNavItem,
} from "@byearlybird/ui";
import { MagnifyingGlassIcon, UsersIcon } from "@phosphor-icons/react";
import type { User } from "@starling/contract";
import { use, useRef, useState, type FormEvent, type ReactNode } from "react";
import { DashboardNameContext } from "../dashboard-name";
import { api } from "../client";
import { router } from "../router";
import { signOut } from "../session-actions";
import { useAction } from "../use-action";

export const usersLayout = createLayout({
  loader: async () => (await api.admin.users.list()).users,
  component: UsersLayout,
});

/** On a phone, the list and the open user each take the whole screen, so only one shows. */
function UsersLayout({
  params,
  children,
}: {
  /** The open page's. */
  params: { id?: string };
  children: ReactNode;
}) {
  const users = usersLayout.useData();
  const dashboardName = use(DashboardNameContext);
  const isUserOpen = params.id !== undefined;

  return (
    <div className="flex h-full">
      <aside
        data-user-open={isUserOpen || undefined}
        className="flex w-full shrink-0 flex-col gap-4 border-border px-4 pt-5 pb-4 max-md:data-user-open:hidden md:w-72 md:border-r"
      >
        <header className="flex items-baseline justify-between gap-3 px-3">
          <h2 className="min-w-0 truncate text-heading">{dashboardName}</h2>
          <p className="shrink-0 text-label text-text-muted">
            {users.length.toLocaleString()}{" "}
            {users.length === 1 ? "user" : "users"}
          </p>
        </header>
        {users.length === 0 ? (
          <EmptyState
            icon={UsersIcon}
            title="No users yet"
            detail="They show up here once your app signs them up."
          />
        ) : (
          <UserSearch users={users} openUserId={params.id} />
        )}
        <SignOutButton />
      </aside>
      <main
        data-user-open={isUserOpen || undefined}
        className="min-w-0 flex-1 max-md:not-data-user-open:hidden"
      >
        {children}
      </main>
    </div>
  );
}

function UserSearch({
  users,
  openUserId,
}: {
  users: User[];
  openUserId: string | undefined;
}) {
  const [query, setQuery] = useState("");
  const listRef = useRef<HTMLElement>(null);
  const emailPart = query.trim().toLowerCase();
  const matches = users.filter((user) => user.email.includes(emailPart));

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (emailPart === "") return;
    // The router follows clicks on links, so this opens the first match.
    listRef.current?.querySelector("a")?.click();
  }

  return (
    <>
      <form role="search" onSubmit={handleSubmit}>
        <InputGroup>
          <InputIcon>
            <MagnifyingGlassIcon />
          </InputIcon>
          <Input
            type="search"
            aria-label="Find a user by email"
            placeholder="Find a user"
            autoComplete="off"
            autoFocus={openUserId === undefined}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </InputGroup>
      </form>
      <ScrollArea className="flex-1">
        <ScrollAreaViewport>
          {matches.length === 0 && (
            <Message tone="muted" className="px-3">
              No users match.
            </Message>
          )}
          {/* The padding keeps the open user's outline from being clipped. */}
          <SidebarNav ref={listRef} aria-label="Users" className="p-px">
            {matches.map((user) => (
              <SidebarNavItem
                key={user.id}
                href={router.href("/admin/users/:id", {
                  params: { id: user.id },
                })}
                active={user.id === openUserId}
              >
                <span className="min-w-0 truncate">{user.email}</span>
              </SidebarNavItem>
            ))}
          </SidebarNav>
        </ScrollAreaViewport>
      </ScrollArea>
    </>
  );
}

function SignOutButton() {
  const { error, isPending, run } = useAction();

  function handleSignOut() {
    void run(signOut);
  }

  return (
    <div className="flex flex-col items-start gap-2">
      {error && <Message tone="danger">{error}</Message>}
      <Button
        intent="ghost"
        size="sm"
        disabled={isPending}
        onClick={handleSignOut}
      >
        Sign out
      </Button>
    </div>
  );
}
