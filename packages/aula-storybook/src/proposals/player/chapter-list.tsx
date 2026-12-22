// The list of the chapters of a video. It is Kumo's `TableOfContents`: a quiet line at the left, and
// the current chapter has the accent on that line.
import { TableOfContents } from "@cloudflare/kumo";
import type { Ref } from "react";

import { clock } from "../../../../aula-player/src/timeline.ts";
import { chapterLabel } from "../../../../aula-player/src/views.ts";
import { type MockVideo, STRINGS } from "./data.ts";

export function ChapterList({
  video,
  times,
  current,
  currentRef,
  onPick,
}: {
  readonly video: MockVideo;
  /** Shows the start of each chapter: only of the video. */
  readonly times: boolean;
  readonly current: number;
  readonly currentRef: Ref<HTMLAnchorElement>;
  readonly onPick: (at: number) => void;
}) {
  return (
    <TableOfContents aria-label={STRINGS.side.chapters}>
      <TableOfContents.List className="m-0 list-none gap-0 p-0">
        {video.chapters.map(({ title, start }, at) => (
          <TableOfContents.Item
            key={title}
            {...(at === current ? { ref: currentRef } : {})}
            active={at === current}
            render={<button type="button" aria-label={chapterLabel(at, title, times ? clock(start) : null)} />}
            onClick={() => onPick(at)}
            className={`cursor-pointer overflow-visible border-y-0 border-r-0 bg-transparent py-2 pr-2 pl-3 text-[14px] whitespace-normal hover:bg-kumo-tint hover:font-normal focus-visible:-outline-offset-2 max-wide:py-3 ${
              at === current ? "bg-kumo-tint font-semibold hover:font-semibold" : ""
            }`}
          >
            <span className="flex items-baseline gap-2">
              <span className="w-4 flex-none tabular-nums">{at}</span>
              <span className="min-w-0 flex-1 wrap-anywhere text-kumo-default">{title}</span>
              {times && <span className="flex-none font-normal text-kumo-subtle tabular-nums">{clock(start)}</span>}
            </span>
          </TableOfContents.Item>
        ))}
      </TableOfContents.List>
    </TableOfContents>
  );
}
