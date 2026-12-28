import {
  ScrollArea,
  ScrollAreaViewport,
  Sheet,
  SheetCloseButton,
  SheetHeader,
  SheetPopup,
  SheetTrigger,
} from "@byearlybird/ui";
import type { Collection } from "@starling/contract";

type DatabaseRecord = Collection["records"][number];

/** Cuts long values short. Each row opens its record in full. */
export function RecordsTable({ records }: { records: DatabaseRecord[] }) {
  if (records.length === 0) return null;

  // Records needn't share the same fields, so there is a column for every field that any has.
  const fields = [
    ...new Set(records.flatMap((record) => Object.keys(record.values))),
  ];

  return (
    // A flex column, so that a long table is cut to the space left and scrolls.
    <ScrollArea
      orientation="both"
      className="flex flex-col rounded-content border border-border bg-surface"
    >
      {/* Isolated, so that the header stays under the scrollbars. */}
      <ScrollAreaViewport className="isolate rounded-content">
        <table className="w-full text-left text-control">
          <thead className="sticky top-0 z-10 bg-surface text-label text-text-muted shadow-[inset_0_-1px_0_var(--color-border)]">
            <tr>
              <th className="px-4 py-3">ID</th>
              {fields.map((field) => (
                <th key={field} className="px-4 py-3">
                  {field}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {records.map((record) => (
              <tr
                key={record.id}
                className="relative border-b border-border align-top last:border-b-0 hover:bg-surface-hover"
              >
                <td className="px-4 py-3 whitespace-nowrap text-text-muted">
                  <RecordSheet record={record} />
                </td>
                {fields.map((field) => (
                  <td key={field} className="px-4 py-3">
                    <div className="line-clamp-3 w-max max-w-sm break-words whitespace-pre-wrap">
                      {formatValue(record.values[field], { indent: 0 })}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollAreaViewport>
    </ScrollArea>
  );
}

function RecordSheet({ record }: { record: DatabaseRecord }) {
  return (
    <Sheet>
      {/* Its `after` covers the row, so a click anywhere in it opens the record. */}
      <SheetTrigger className="after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus-ring">
        {record.id}
      </SheetTrigger>
      <SheetPopup size="large">
        <SheetHeader title={<span className="break-all">{record.id}</span>} />
        <dl className="flex flex-col gap-4 select-text">
          {Object.entries(record.values).map(([field, value]) => (
            <div key={field}>
              <dt className="text-label text-text-muted">{field}</dt>
              <dd className="break-words whitespace-pre-wrap">
                {formatValue(value, { indent: 2 })}
              </dd>
            </div>
          ))}
        </dl>
        <SheetCloseButton />
      </SheetPopup>
    </Sheet>
  );
}

/** Text as it is, and anything else as JSON. A field that the record lacks is left blank. */
function formatValue(
  value: unknown,
  { indent }: { indent: number },
): string | undefined {
  return typeof value === "string"
    ? value
    : JSON.stringify(value, null, indent);
}
