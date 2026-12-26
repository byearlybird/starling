import {
  EmptyState,
  ScrollArea,
  ScrollAreaViewport,
  SidebarNav,
  SidebarNavItem,
} from "@byearlybird/ui";
import { FilesIcon } from "@phosphor-icons/react";
import type { Collection, User } from "@sync/contract";

export function UserFile({
  data: { user, name, collections },
  search,
}: {
  data: { user: User; name: string; collections: Collection[] };
  search: { collection?: string };
}) {
  // Falls back to one with records, as a collection stays listed once its records are all deleted.
  const selected =
    collections.find((collection) => collection.name === search.collection) ??
    collections.find((collection) => collection.recordCount > 0) ??
    collections[0];

  return (
    <ScrollArea className="h-full">
      <ScrollAreaViewport>
        <main className="mx-auto flex max-w-7xl flex-col gap-10 px-6 py-10">
          <header className="flex flex-col gap-2">
            <a href={`/users/${user.id}`} className="self-start underline">
              {user.email}
            </a>
            <h1 className="page-title break-words">{name}</h1>
          </header>

          {selected ? (
            <div className="flex flex-col gap-8 md:flex-row">
              {collections.length > 1 && (
                <CollectionNav collections={collections} selected={selected} />
              )}
              <CollectionSection key={selected.name} collection={selected} />
            </div>
          ) : (
            <EmptyState
              icon={FilesIcon}
              title="Nothing in this file yet"
              detail="Records show up here once their app syncs some."
            />
          )}
        </main>
      </ScrollAreaViewport>
    </ScrollArea>
  );
}

function CollectionNav({
  collections,
  selected,
}: {
  collections: Collection[];
  selected: Collection;
}) {
  return (
    <SidebarNav aria-label="Collections" className="shrink-0 md:w-56">
      {collections.map((collection) => (
        <SidebarNavItem
          key={collection.name}
          href={`?collection=${encodeURIComponent(collection.name)}`}
          active={collection === selected}
        >
          <span className="min-w-0 flex-1 truncate">{collection.name}</span>
          <span className="text-label text-text-muted">
            {collection.recordCount.toLocaleString()}
          </span>
        </SidebarNavItem>
      ))}
    </SidebarNav>
  );
}

function CollectionSection({ collection }: { collection: Collection }) {
  const { name, recordCount, records } = collection;
  // Records needn't share the same fields, so there is a column for every field that any has.
  const fields = [
    ...new Set(records.flatMap((record) => Object.keys(record.values))),
  ];

  return (
    <section className="flex min-w-0 flex-1 flex-col gap-3">
      <header>
        <h2 className="text-heading break-words">{name}</h2>
        <p className="text-label text-text-muted">
          {records.length < recordCount
            ? `First ${records.length} of ${recordCount.toLocaleString()} records`
            : `${recordCount.toLocaleString()} ${recordCount === 1 ? "record" : "records"}`}
        </p>
      </header>
      {records.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-control select-text">
            <thead>
              <tr className="border-b border-border">
                <th className="py-2 pr-6">ID</th>
                {fields.map((field) => (
                  <th key={field} className="py-2 pr-6">
                    {field}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {records.map((record) => (
                <tr key={record.id} className="border-b border-border align-top">
                  <td className="py-2 pr-6 whitespace-nowrap">{record.id}</td>
                  {fields.map((field) => (
                    <td key={field} className="py-2 pr-6">
                      <div className="w-max max-w-sm break-words whitespace-pre-wrap">
                        {formatValue(record.values[field])}
                      </div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Text as it is, and anything else as JSON. A field that the record lacks is left blank. */
function formatValue(value: unknown): string | undefined {
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}
