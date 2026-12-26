import {
  EmptyState,
  ListRow,
  ListRowContent,
  ListRowDetail,
  ListRowTitle,
  ScrollArea,
  ScrollAreaViewport,
} from "@byearlybird/ui";
import { FilesIcon } from "@phosphor-icons/react";
import type { User, UserFile } from "@sync/contract";

export function UserFiles({
  data: { user, files },
}: {
  data: { user: User; files: UserFile[] };
}) {
  return (
    <ScrollArea className="h-full">
      <ScrollAreaViewport>
        <main className="mx-auto flex max-w-2xl flex-col gap-6 px-6 py-10">
          <header className="flex flex-col gap-2">
            <a href="/" className="self-start underline">
              Users
            </a>
            <h1 className="page-title break-words">{user.email}</h1>
          </header>

          {files.length === 0 && (
            <EmptyState
              icon={FilesIcon}
              title="No files yet"
              detail="A database shows up here once their app syncs it."
            />
          )}
          <ul>
            {files.map((file) => (
              <ListRow key={file.name} render={<li />}>
                <ListRowContent className="select-text">
                  <ListRowTitle>
                    <a
                      href={`/users/${user.id}/files/${file.name}`}
                      className="underline"
                    >
                      {file.name}
                    </a>
                  </ListRowTitle>
                  <ListRowDetail className="text-label">
                    {formatSize(file.sizeBytes)}, changed{" "}
                    {new Date(file.modifiedAtMs).toLocaleString()}
                  </ListRowDetail>
                </ListRowContent>
              </ListRow>
            ))}
          </ul>
        </main>
      </ScrollAreaViewport>
    </ScrollArea>
  );
}

function formatSize(bytes: number): string {
  const kilobytes = bytes / 1000;
  return kilobytes < 1000
    ? `${Math.ceil(kilobytes)} KB`
    : `${(kilobytes / 1000).toFixed(1)} MB`;
}
