// The one look of what a person wrote: a comment on a video, and a message of a thread. The text is first. The
// person and the day are below it, small and grey. The actions are icons at the end of the row.
import { Button } from "@cloudflare/kumo";
import { Icon } from "aula-ui/icon";
import type { IconName } from "aula-ui/icon-html";
import { SURFACE } from "aula-ui/surface";
import type { MouseEvent, ReactNode } from "react";

import type { Message } from "./generated/contract.ts";
import { day, shortTime } from "./page-texts.ts";
import { CodeId } from "./videos.tsx";

/** A list of messages in a box, and one item of it. */
export const LIST = `m-0 flex list-none flex-col overflow-hidden rounded-lg p-0 ${SURFACE}`;
export const ITEM = "border-b border-kumo-hairline last:border-b-0";

/** The box with a line at its left, below a comment: its answers, or the sentence that it is about. */
export const BELOW = "border-l-2 border-kumo-hairline pl-3";

/** The heading of a part of a list: a chapter, or a deleted video. */
export function ListHeading({ children }: { readonly children: ReactNode }) {
  return <h3 className="m-0 text-[13px] leading-5 font-medium text-kumo-subtle wrap-anywhere">{children}</h3>;
}

/** The quiet line: the person and the day, then what the message did. A long email is cut, so the day stays beside
 * it. */
export function Byline({
  said: { person, platform, time },
  id,
  did,
  mark,
}: {
  readonly said: Pick<Message, "person" | "platform" | "time">;
  /** The id of the comment or of the thread, in code mode. */
  readonly id?: string | null | undefined;
  readonly did?: ReactNode | null | undefined;
  readonly mark?: ReactNode | null | undefined;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1 text-[13px] leading-5 text-kumo-subtle">
      <span className="flex max-w-full min-w-0 whitespace-pre">
        <span className="truncate" title={person}>
          {person}
        </span>
        {platform === "mcp" && "'s agent"}
        {" · "}
        <time dateTime={time} title={shortTime(time)}>
          {day(time)}
        </time>
      </span>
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

/** One message: the text, then its quiet line. On a phone the actions are at the end of the quiet line, so the text
 * has all the width. */
export function MessageText({
  text,
  below,
  actions,
  ...byline
}: Parameters<typeof Byline>[0] & {
  readonly text: string;
  /** What is under the quiet line. */
  readonly below?: ReactNode | null | undefined;
  readonly actions?: ReactNode | null | undefined;
}) {
  return (
    <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 upto640:gap-x-1 wrap-anywhere">
      <p className="m-0 whitespace-pre-wrap text-kumo-default upto640:col-span-2">{text}</p>
      <div className="col-start-1 min-w-0">
        <Byline {...byline} />
      </div>
      {actions != null && (
        <div className="col-start-2 row-start-1 -my-1.5 -mr-2 flex self-start upto640:row-start-2 pointer-coarse:-my-2.5 pointer-coarse:-mr-3">
          {actions}
        </div>
      )}
      {below != null && <div className="col-span-2 mt-1 text-[13px] leading-5 text-kumo-subtle">{below}</div>}
    </div>
  );
}

/** A quiet action of a message: an icon, with its name for a screen reader and in a tooltip. */
export function MessageAction({
  icon,
  name,
  onClick,
}: {
  readonly icon: IconName;
  readonly name: string;
  readonly onClick: (event: MouseEvent<HTMLElement>) => void;
}) {
  return (
    <Button
      variant="ghost"
      shape="square"
      title={name}
      icon={<Icon name={icon} className="size-4" />}
      className="size-8 text-kumo-subtle hover:text-kumo-default pointer-coarse:size-10"
      onClick={onClick}
    />
  );
}
