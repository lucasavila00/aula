// A row of a table or of a list that opens a page. The row is one plain link, so what the browser does with a link works at
// each place of it: a middle click, Ctrl+click, "Open link in new tab" and "Copy link address" (ADR 37).
import { Table } from "@cloudflare/kumo";
import { InertiaLink } from "aula-inertia/react";
import type { ReactNode } from "react";

import type { CloudDecl } from "./app.ts";

/** The place that the link of the row covers. */
const ROW = "relative isolate hover:bg-kumo-tint";

/** An item of a list. The item itself opens nothing. */
export function ListRow({
  className,
  children,
}: {
  readonly className?: string | null | undefined;
  readonly children: ReactNode;
}) {
  return <li className={`border-b border-kumo-hairline px-4 py-3 last:border-b-0 ${className ?? ""}`}>{children}</li>;
}

/** The row that opens a page: a `Table.Row`, or an item of a list. It always has one `RowLink`, which opens the page. Each
 * other link, button and menu of the row is in a `RowPart`. When only some rows of a list open a page, the rows are a
 * `ListRow` or a `Table.Row`, and the name is a `PageLink`. */
export function LinkRow({
  as,
  className,
  children,
}: {
  readonly as: "tr" | "li";
  /** Only for the places of its parts, for example `flex`. */
  readonly className?: string | null | undefined;
  readonly children: ReactNode;
}) {
  if (as === "tr") return <Table.Row className={`${ROW} ${className ?? ""}`}>{children}</Table.Row>;
  return <ListRow className={`${ROW} ${className ?? ""}`}>{children}</ListRow>;
}

/** The link of the row, around its title. It covers the row, and its focus ring is around the row. */
export function RowLink(
  props: Parameters<typeof InertiaLink<CloudDecl>>[0] & {
    readonly className?: null | undefined;
    readonly onClick?: null | undefined;
  },
) {
  return (
    <InertiaLink
      {...props}
      data-row-link=""
      className="font-medium text-kumo-strong after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-solid focus-visible:after:outline-kumo-brand"
    />
  );
}

/** Another link, a button or a menu of the row: it is above the link of the row. A click on a text in it is for the row. */
export function RowPart({
  inText,
  children,
}: {
  /** A link in a sentence: a long one goes on in the next line. */
  readonly inText?: boolean | null | undefined;
  readonly children: ReactNode;
}) {
  return (
    <span
      className={`pointer-events-none relative z-1 [&_:is(a,button)]:pointer-events-auto ${inText === true ? "" : "inline-flex max-w-full min-w-0"}`}
    >
      {children}
    </span>
  );
}
