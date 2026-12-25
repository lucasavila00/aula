// The controls of a long list, which the server gives in pages (ADR 52).
import { Pagination } from "@cloudflare/kumo";

import type { ShownWarnings } from "./generated/contract.ts";

/** The controls of a list in pages: which items it shows, and the buttons to the other pages. A list of one
 * page has none. */
export function PageControls({
  page: { items, total, start, size, previousCursor, nextCursor },
  onCursor,
}: {
  readonly page: Omit<ShownWarnings["page"], "items"> & { readonly items: readonly unknown[] };
  readonly onCursor: (cursor: string | null | undefined) => void;
}) {
  if (total <= size) return null;
  const page = start / size + 1;
  return (
    <Pagination
      page={page}
      perPage={size}
      totalCount={total}
      setPage={(next) => onCursor(next > page ? nextCursor : previousCursor)}
    >
      <Pagination.Info className="grow">
        {() => (
          <span aria-live="polite">{`${String(start + 1)}–${String(start + items.length)} of ${String(total)}`}</span>
        )}
      </Pagination.Info>
      <Pagination.Controls controls="simple" className="grow-0" />
    </Pagination>
  );
}
