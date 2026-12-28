import { EmptyState, NavTabs, NavTabsItem } from "@byearlybird/ui";
import { FilesIcon } from "@phosphor-icons/react";
import type { Collection } from "@starling/contract";
import { RecordsTable } from "./records-table";

/** What a database holds, one collection at a time. */
export function Collections({
  collections,
  hrefFor,
  openName,
  detail,
}: {
  collections: Collection[];
  hrefFor: (collectionName: string) => string;
  openName: string | undefined;
  /** About the database as a whole. */
  detail: string | undefined;
}) {
  // Falls back to one with records, as a collection stays listed once its records are all deleted.
  const open =
    collections.find((collection) => collection.name === openName) ??
    collections.find((collection) => collection.recordCount > 0) ??
    collections[0];

  if (!open) {
    return (
      <EmptyState
        icon={FilesIcon}
        title="Nothing in this database yet"
        detail="Records show up here once their app syncs some."
      />
    );
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-4 px-5 pt-4 pb-6 md:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <NavTabs variant="pill" aria-label="Collections">
          {collections.map((collection) => (
            <NavTabsItem
              key={collection.name}
              href={hrefFor(collection.name)}
              active={collection === open}
            >
              {collection.name}
              <span className="font-normal">
                {collection.recordCount.toLocaleString()}
              </span>
            </NavTabsItem>
          ))}
        </NavTabs>
        <p className="text-label text-text-muted">{detail}</p>
      </div>
      {/* Keyed, so that each collection starts from the top. */}
      <RecordsTable key={open.name} records={open.records} />
      <p className="text-label text-text-muted">{describeCount(open)}</p>
    </section>
  );
}

function describeCount({ records, recordCount }: Collection): string {
  if (records.length < recordCount) {
    return `First ${records.length} of ${recordCount.toLocaleString()} records`;
  }
  return `${recordCount.toLocaleString()} ${recordCount === 1 ? "record" : "records"}`;
}
