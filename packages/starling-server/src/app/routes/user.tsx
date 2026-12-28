import { createPage } from "@byearlybird/router/react";
import {
  EmptyState,
  NavTabs,
  NavTabsItem,
  ScrollArea,
  ScrollAreaViewport,
} from "@byearlybird/ui";
import { CaretLeftIcon, DatabaseIcon } from "@phosphor-icons/react";
import type { User, UserDatabase, UserDetails } from "@starling/contract";
import { api } from "../client";
import { Collections } from "../components/collections";
import { DeleteUserDialog } from "../components/delete-user-dialog";
import { ResetPasswordDialog } from "../components/reset-password-dialog";

type Search = { collection?: string };

export const userPage = createPage("/admin/users/:id", readSearch, {
  loader: ({ params }) => api.admin.users.read(params),
  component: ({ search }) => (
    <UserView details={userPage.useData()} openCollection={search.collection} />
  ),
});

export const userDatabasePage = createPage(
  "/admin/users/:id/databases/:database",
  readSearch,
  {
    loader: ({ params }) => api.admin.users.read(params),
    component: ({ search }) => (
      <UserView
        details={userDatabasePage.useData()}
        openCollection={search.collection}
      />
    ),
  },
);

function readSearch({ collection }: Record<string, string>): Search {
  return { collection };
}

function UserView({
  details: { user, databases, openDatabase },
  openCollection,
}: {
  details: UserDetails;
  openCollection: string | undefined;
}) {
  const openDetails = databases.find(
    (database) => database.name === openDatabase?.name,
  );

  return (
    <ScrollArea className="h-full">
      <ScrollAreaViewport>
        {/* The records scroll in what the rest leaves, and a short window scrolls it all. */}
        <div className="flex h-full min-h-130 flex-col">
          <header className="flex flex-col gap-3 px-5 pt-4 pb-3 md:px-8 md:pt-7">
            <a
              href="/admin"
              className="flex h-10 items-center gap-1.5 self-start text-control md:hidden"
            >
              <CaretLeftIcon aria-hidden="true" />
              Users
            </a>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
              <div className="min-w-0 select-text">
                <h1 className="page-title break-words">{user.email}</h1>
                <p className="text-label text-text-muted">
                  Added {new Date(user.createdAtMs).toLocaleDateString()}
                </p>
              </div>
              {/* Keyed, so that nothing of a dialog carries over to the next user. */}
              <div key={user.id} className="flex flex-wrap gap-2">
                <ResetPasswordDialog user={user} />
                <DeleteUserDialog user={user} />
              </div>
            </div>
          </header>

          {openDatabase ? (
            <>
              <DatabaseTabs
                user={user}
                databases={databases}
                openName={openDatabase.name}
              />
              <Collections
                collections={openDatabase.collections}
                openName={openCollection}
                detail={openDetails && describeDatabase(openDetails)}
              />
            </>
          ) : (
            <EmptyState
              icon={DatabaseIcon}
              title="No databases yet"
              detail="They show up here once their app syncs them."
            />
          )}
        </div>
      </ScrollAreaViewport>
    </ScrollArea>
  );
}

function DatabaseTabs({
  user,
  databases,
  openName,
}: {
  user: User;
  databases: UserDatabase[];
  openName: string;
}) {
  return (
    <NavTabs aria-label="Databases" className="px-5 md:px-8">
      {databases.map((database) => (
        <NavTabsItem
          key={database.name}
          href={`/admin/users/${user.id}/databases/${database.name}`}
          active={database.name === openName}
        >
          {database.name}
        </NavTabsItem>
      ))}
    </NavTabs>
  );
}

function describeDatabase({ sizeBytes, modifiedAtMs }: UserDatabase): string {
  const modifiedAt = new Date(modifiedAtMs).toLocaleString([], {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return `${formatSize(sizeBytes)}, changed ${modifiedAt}`;
}

function formatSize(bytes: number): string {
  const kilobytes = bytes / 1000;
  return kilobytes < 1000
    ? `${Math.ceil(kilobytes)} KB`
    : `${(kilobytes / 1000).toFixed(1)} MB`;
}
