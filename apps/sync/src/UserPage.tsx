import {
  EmptyState,
  NavTabs,
  NavTabsItem,
  ScrollArea,
  ScrollAreaViewport,
} from "@byearlybird/ui";
import { CaretLeftIcon, FilesIcon } from "@phosphor-icons/react";
import type { Collection, User, UserFile } from "@sync/contract";
import { api } from "./client";
import { Collections } from "./Collections";
import { DeleteUserDialog } from "./DeleteUserDialog";
import { ResetPasswordDialog } from "./ResetPasswordDialog";

type UserPageData = {
  user: User;
  files: UserFile[];
  /** `null` if the user has no files. */
  openFile: { name: string; collections: Collection[] } | null;
};

/** Opens the user's first file unless given the name of another. */
export async function loadUserPage({
  id,
  name,
}: {
  id: string;
  name?: string;
}): Promise<UserPageData> {
  if (name !== undefined) {
    const [{ user, files }, openFile] = await Promise.all([
      api.admin.users.files({ id }),
      api.admin.users.file({ id, name }),
    ]);
    return { user, files, openFile };
  }

  const { user, files } = await api.admin.users.files({ id });
  const firstFile = files[0];
  if (!firstFile) return { user, files, openFile: null };

  const openFile = await api.admin.users.file({ id, name: firstFile.name });
  return { user, files, openFile };
}

export function UserPage({
  data: { user, files, openFile },
  search,
}: {
  data: UserPageData;
  search: { collection?: string };
}) {
  const fileDetails = files.find((file) => file.name === openFile?.name);

  return (
    <ScrollArea className="h-full">
      <ScrollAreaViewport>
        {/* The records scroll in what the rest leaves, and a short window scrolls it all. */}
        <div className="flex h-full min-h-130 flex-col">
          <header className="flex flex-col gap-3 px-5 pt-4 pb-3 md:px-8 md:pt-7">
            <a
              href="/"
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

          {openFile ? (
            <>
              <FileTabs user={user} files={files} openName={openFile.name} />
              <Collections
                collections={openFile.collections}
                openName={search.collection}
                detail={fileDetails && describeFile(fileDetails)}
              />
            </>
          ) : (
            <EmptyState
              icon={FilesIcon}
              title="No files yet"
              detail="A database shows up here once their app syncs it."
            />
          )}
        </div>
      </ScrollAreaViewport>
    </ScrollArea>
  );
}

function FileTabs({
  user,
  files,
  openName,
}: {
  user: User;
  files: UserFile[];
  openName: string;
}) {
  return (
    <NavTabs aria-label="Files" className="px-5 md:px-8">
      {files.map((file) => (
        <NavTabsItem
          key={file.name}
          href={`/users/${user.id}/files/${file.name}`}
          active={file.name === openName}
        >
          {file.name}
        </NavTabsItem>
      ))}
    </NavTabs>
  );
}

function describeFile({ sizeBytes, modifiedAtMs }: UserFile): string {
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
