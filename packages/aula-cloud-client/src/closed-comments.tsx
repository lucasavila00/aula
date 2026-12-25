// The closed comments of a list. One button shows them after the open ones, and each has the answer that closed it. The
// list only shows: nobody writes on a closed comment of a published video.
import type { Capabilities } from "@beff/diy";
import { Badge, Button, Link, Text } from "@cloudflare/kumo";
import { Link as InertiaLink, useAction } from "aula-inertia/react";
import { type ReactNode, useRef, useState } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import type { ClosedComment, ClosedComments, ShowClosedComments } from "./generated/contract.ts";
import { BELOW, MessageText } from "./message.tsx";
import { PageControls } from "./page-controls.tsx";
import { day, oldParagraph, shortTime } from "./page-texts.ts";
import { type BelowVideo, GoTo } from "./way-back.tsx";

/** The state of the closed comments of a list, its button and the controls of its pages. */
export function useClosedList(
  capabilities: Capabilities<CloudInertiaCapability>,
  /** The page. */
  { address, link }: Pick<ShowClosedComments, "address" | "link">,
  /** Those that the server gives in pages. Null: the page has none. */
  closed: ClosedComments | null | undefined,
  /** How many others the page has already. */
  others?: number | null | undefined,
) {
  const [shown, setShown] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const show = useAction(capabilities, "/actions/comments/closed");
  const count = closed?.count ?? 0;
  const total = count + (others ?? 0);
  const page = shown ? closed?.page : null;
  const read = (cursor: string | null | undefined): void =>
    void show.submit(
      { address, link, cursor },
      { only: ["closed"], preserveScroll: true, preserveState: true, onSuccess: () => setShown(true) },
    );
  return {
    shown,
    items: page?.items ?? [],
    hide: (): void => setShown(false),
    focus: (): HTMLElement | null | undefined => button.current,
    button:
      total === 0 ? null : (
        <Button
          ref={button}
          variant="ghost"
          loading={show.pending}
          onClick={() => {
            if (shown || count === 0) setShown(!shown);
            else read(null);
          }}
        >
          {shown ? "Hide closed" : `Show ${String(total)} closed`}
        </Button>
      ),
    controls: page == null ? null : <PageControls page={page} onCursor={read} />,
  };
}

/** The first line of a list of comments: the heading with the number of the open ones, then the button of the closed
 * ones. */
export function CommentsHead({
  of,
  count,
  closed,
  children,
}: {
  /** What the comments are on, when it is not the page. */
  readonly of?: string | null | undefined;
  /** Null: the tab is the heading. */
  readonly count: number | null | undefined;
  readonly closed: ReactNode | null | undefined;
  /** At the end of the line. */
  readonly children?: ReactNode | null | undefined;
}) {
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-3">
      {count != null && (
        <Text variant="heading" as="h2">
          Comments{of == null ? "" : ` on ${of}`} ({String(count)})
        </Text>
      )}
      {closed != null && <span className={count == null ? "-ml-3" : "-ml-2"}>{closed}</span>}
      <span className="ml-auto flex items-center gap-3">{children}</span>
    </div>
  );
}

/** A closed comment on a published video: its paragraph, then its answer. */
export function ClosedRow({
  capabilities,
  codeMode,
  address,
  comment,
  on,
  video,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly codeMode: boolean;
  readonly address: string;
  readonly comment: ClosedComment;
  /** Where the comment is, in a list that has others too. */
  readonly on?: string | null | undefined;
  /** The video above the list. */
  readonly video?: BelowVideo | null | undefined;
}) {
  const { answer, closed, place } = comment;
  return (
    <MessageText
      text={comment.text}
      said={comment}
      id={codeMode ? comment.id : null}
      mark={<Badge variant="secondary">Closed</Badge>}
      below={
        <div className="flex flex-col gap-1">
          {on != null && <p className="m-0">{on}</p>}
          {video == null || place == null ? (
            <p className="m-0">{oldParagraph(comment)}</p>
          ) : (
            <GoTo place={place} video={video} />
          )}
          <div className={`mt-1 text-[14px] ${BELOW}`}>
            {answer.kind === "person" ? (
              <MessageText
                text={answer.text}
                said={{ person: answer.person, platform: "web", time: closed }}
                did="closed it"
              />
            ) : (
              <p className="m-0 text-kumo-default">
                Fixed in{" "}
                <Link
                  variant="plain"
                  render={
                    <InertiaLink
                      capabilities={capabilities}
                      to="/projects/{address}/history/{version}"
                      params={{ address, version: answer.number }}
                    />
                  }
                >
                  version {String(answer.number)}
                </Link>{" "}
                <span className="text-[13px] text-kumo-subtle">
                  ·{" "}
                  <time dateTime={closed} title={shortTime(closed)}>
                    {day(closed)}
                  </time>
                </span>
              </p>
            )}
          </div>
        </div>
      }
    />
  );
}
