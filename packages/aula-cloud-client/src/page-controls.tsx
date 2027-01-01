// The controls of a long list, which the server gives in pages (ADR 52).
import { Pagination } from "@cloudflare/kumo";

import type { PageOf, RunsProps } from "./generated/contract.ts";
import type { Finding } from "aula-contract";

/** The controls of a list in pages: which items it shows, and the buttons to the other pages. A list of one
 * page has none. */
export function PageControls({
  page: { items, total, start, size, previousCursor, nextCursor },
  onCursor,
}: {
  readonly page: Omit<PageOf<Finding>, "items"> & { readonly items: readonly unknown[] };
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

/** The buttons to the other pages of a list that gets new items at its start: it has no total. A list of one page has
 * none. */
export function PageAfterControls({
  page: { previousCursor, nextCursor },
  onCursor,
}: {
  readonly page: Pick<RunsProps["runs"], "previousCursor" | "nextCursor">;
  readonly onCursor: (cursor: string | null | undefined) => void;
}) {
  if (previousCursor == null && nextCursor == null) return null;
  // The number is not on the screen. Kumo only needs to know if there is a page before this one.
  const page = previousCursor == null ? 1 : 2;
  return (
    <Pagination
      page={page}
      hasNextPage={nextCursor != null}
      setPage={(next) => onCursor(next > page ? nextCursor : previousCursor)}
    >
      <Pagination.Controls controls="simple" />
    </Pagination>
  );
}
