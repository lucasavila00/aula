// The one look of what a person wrote: an issue on a video, and a comment on a draft. The text is first. The
// person and the day are below it, small and grey. The "…" menu with the actions is at the end of the row.
import type { ReactNode } from "react";

import { Person } from "./done-by.tsx";
import type { CommentAnswer } from "./generated/contract.ts";
import { Marked } from "./marked.tsx";
import { day, shortTime } from "./page-texts.ts";
import { CodeId } from "./videos.tsx";

/** One item of a list of messages. */
export const ITEM = "border-b border-kumo-hairline last:border-b-0";

/** The box with a line at its left, below an issue or a comment: its answers, or the paragraph that it is about. */
export const BELOW = "border-l-2 border-kumo-hairline pl-3";

/** The quiet line: the person and the day, then what the message did. A long email is cut, so the day stays beside
 * it. */
export function Byline({
  said: { person, platform, time, revision },
  id,
  did,
  mark,
  words,
}: {
  /** With a revision, it is a comment on a draft. */
  readonly said: Pick<CommentAnswer, "person" | "platform" | "time"> & Partial<Pick<CommentAnswer, "revision">>;
  /** The id of the issue or of the comment, in code mode. */
  readonly id?: string | null | undefined;
  readonly did?: ReactNode | null | undefined;
  readonly mark?: ReactNode | null | undefined;
  /** The words of the search of the list. */
  readonly words?: readonly string[] | null | undefined;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1 text-[13px] leading-5 text-kumo-subtle">
      <span className="flex max-w-full min-w-0 whitespace-pre">
        <Person email={person} words={words} />
        {platform === "mcp" && "'s agent"}
        {" · "}
        <time dateTime={time} title={shortTime(time)}>
          {day(time)}
        </time>
      </span>
      {revision != null && <span>· Revision {revision}</span>}
      {did != null && <span>· {did}</span>}
      {id != null && (
        <span>
          · <CodeId>{`#${id.slice(0, 8)}`}</CodeId>
        </span>
      )}
      {mark}
    </div>
  );
}

/** One message: the text, then its quiet line. On a phone the menu is at the end of the quiet line, so the text
 * has all the width. */
export function MessageText({
  text,
  below,
  menu,
  ...byline
}: Parameters<typeof Byline>[0] & {
  readonly text: string;
  /** What is under the quiet line. */
  readonly below?: ReactNode | null | undefined;
  /** The "…" menu. None when the person can do nothing with the message. */
  readonly menu?: ReactNode | null | undefined;
}) {
  return (
    <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 upto640:gap-x-1 wrap-anywhere">
      <p className="m-0 whitespace-pre-wrap text-kumo-default upto640:col-span-2">
        <Marked text={text} words={byline.words} />
      </p>
      <div className="col-start-1 min-w-0">
        <Byline {...byline} />
      </div>
      {menu != null && (
        <div className="col-start-2 row-start-1 -my-2 -mr-2 flex self-start upto640:row-start-2">{menu}</div>
      )}
      {below != null && <div className="col-span-2 mt-1 text-[13px] leading-5 text-kumo-subtle">{below}</div>}
    </div>
  );
}
