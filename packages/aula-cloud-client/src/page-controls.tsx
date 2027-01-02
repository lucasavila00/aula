// The controls of a long list, which the server gives in pages (ADR 52).
import { Pagination } from "@cloudflare/kumo";

import { countText } from "aula-ui/numbers";
import type { PageOf, RunsProps } from "./generated/contract.ts";
import type { Finding } from "aula-contract";
import { fill } from "aula-ui/ui-catalog";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** What a screen reader says of the buttons. */
const labelsOf = ({ list }: CloudStrings) => ({
  navigation: list.pages,
  previousPage: list.previous,
  nextPage: list.next,
});

/** The controls of a list in pages: which items it shows, and the buttons to the other pages. A list of one
 * page has none. */
export function PageControls({
  strings,
  page: { items, total, start, size, previousCursor, nextCursor },
  onCursor,
}: {
  readonly strings: CloudStrings;
  readonly page: Omit<PageOf<Finding>, "items"> & { readonly items: readonly unknown[] };
  readonly onCursor: (cursor: string | null | undefined) => void;
}) {
  if (total <= size) return null;
  const page = start / size + 1;
  return (
    <Pagination
      page={page}
      labels={labelsOf(strings)}
      perPage={size}
      totalCount={total}
      setPage={(next) => onCursor(next > page ? nextCursor : previousCursor)}
    >
      <Pagination.Info className="grow">
        {() => (
          <span aria-live="polite">
            {fill(strings.list.range, {
              first: countText(start + 1, strings),
              last: countText(start + items.length, strings),
              total: countText(total, strings),
            })}
          </span>
        )}
      </Pagination.Info>
      <Pagination.Controls controls="simple" className="grow-0" />
    </Pagination>
  );
}

/** The buttons to the other pages of a list that gets new items at its start: it has no total. A list of one page has
 * none. */
export function PageAfterControls({
  strings,
  page: { previousCursor, nextCursor },
  onCursor,
}: {
  readonly strings: CloudStrings;
  readonly page: Pick<RunsProps["runs"], "previousCursor" | "nextCursor">;
  readonly onCursor: (cursor: string | null | undefined) => void;
}) {
  if (previousCursor == null && nextCursor == null) return null;
  // The number is not on the screen. Kumo only needs to know if there is a page before this one.
  const page = previousCursor == null ? 1 : 2;
  return (
    <Pagination
      page={page}
      labels={labelsOf(strings)}
      hasNextPage={nextCursor != null}
      setPage={(next) => onCursor(next > page ? nextCursor : previousCursor)}
    >
      <Pagination.Controls controls="simple" />
    </Pagination>
  );
}
