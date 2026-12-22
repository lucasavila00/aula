// The one list of the side panel: the chapters of a video, or the videos of a playlist. It is Kumo's
// `TableOfContents`: a quiet line at the left, and the current row has the accent on that line.
import { TableOfContents } from "@cloudflare/kumo";
import type { ReactNode, Ref } from "react";

export interface SideRow {
  readonly number: string;
  readonly title: string;
  /** What a screen reader says for the row. */
  readonly label: string;
  /** The line below the title. */
  readonly below?: ReactNode | null | undefined;
  /** What is at the end of the row: a time. */
  readonly end?: string | null | undefined;
}

export function SideList({
  label,
  rows,
  current,
  currentRef,
  onPick,
}: {
  readonly label: string;
  readonly rows: readonly SideRow[];
  readonly current: number;
  readonly currentRef: Ref<HTMLAnchorElement>;
  readonly onPick: (at: number) => void;
}) {
  return (
    <TableOfContents aria-label={label}>
      <TableOfContents.List className="m-0 list-none gap-0 p-0">
        {rows.map((row, at) => (
          <TableOfContents.Item
            key={row.label}
            {...(at === current ? { ref: currentRef } : {})}
            active={at === current}
            render={<button type="button" aria-label={row.label} />}
            onClick={() => onPick(at)}
            className={`cursor-pointer overflow-visible border-y-0 border-r-0 bg-transparent py-2 pr-2 pl-3 text-[14px] whitespace-normal hover:bg-kumo-tint hover:font-normal focus-visible:-outline-offset-2 max-wide:py-3 ${
              at === current ? "bg-kumo-tint font-semibold hover:font-semibold" : ""
            }`}
          >
            <span className="flex items-baseline gap-2">
              <span className="w-4 flex-none tabular-nums">{row.number}</span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="wrap-anywhere text-kumo-default">{row.title}</span>
                {row.below != null && <span className="text-[13px] font-normal text-kumo-subtle">{row.below}</span>}
              </span>
              {row.end != null && (
                <span className="flex-none font-normal text-kumo-subtle tabular-nums">{row.end}</span>
              )}
            </span>
          </TableOfContents.Item>
        ))}
      </TableOfContents.List>
    </TableOfContents>
  );
}
