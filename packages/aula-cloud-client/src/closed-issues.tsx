// The closed issues of a video. One button shows them after the open ones, and each has what closed it. The list only
// shows: nobody writes on a closed issue.
import type { Capabilities } from "@beff/diy";
import { Badge, Button, Link, Text } from "@cloudflare/kumo";
import { InertiaLink, useAction } from "aula-inertia/react";
import { type ReactNode, type Ref, useState } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import type { ClosedIssue, ClosedIssues, IssueAnswer } from "./generated/contract.ts";
import { DraftLink } from "./draft-link.tsx";
import { BELOW, MessageText } from "./message.tsx";
import { PageControls } from "./page-controls.tsx";
import { day, oldParagraph, shortTime } from "./page-texts.ts";
import { type BelowVideo, GoTo } from "./way-back.tsx";

/** The button that shows and hides the closed items of a list. None when there is no closed item. */
export function ClosedButton({
  count,
  shown,
  pending,
  ref,
  onClick,
}: {
  readonly count: number;
  readonly shown: boolean;
  /** The server gives the closed items now. */
  readonly pending?: boolean | null | undefined;
  readonly ref?: Ref<HTMLButtonElement> | null | undefined;
  readonly onClick: () => void;
}) {
  if (count === 0) return null;
  return (
    <Button {...(ref == null ? {} : { ref })} variant="ghost" loading={pending ?? false} onClick={onClick}>
      {shown ? "Hide closed" : `Show ${String(count)} closed`}
    </Button>
  );
}

/** The state of the closed issues of a video, their button and the controls of their pages. */
export function useClosedList(
  capabilities: Capabilities<CloudInertiaCapability>,
  space: string,
  /** The link of the page of the video. */
  link: string,
  closed: ClosedIssues,
) {
  const [shown, setShown] = useState(false);
  const show = useAction(capabilities, "/{space}/actions/issues/closed", { space });
  const page = shown ? closed.page : null;
  const read = (cursor: string | null | undefined): void =>
    void show.submit(
      { link, cursor },
      { only: ["closed"], preserveScroll: true, preserveState: true, onSuccess: () => setShown(true) },
    );
  return {
    items: page?.items ?? [],
    hide: (): void => setShown(false),
    button: (
      <ClosedButton
        count={closed.count}
        shown={shown}
        pending={show.pending}
        onClick={() => {
          if (shown) setShown(false);
          else read(null);
        }}
      />
    ),
    controls: page == null ? null : <PageControls page={page} onCursor={read} />,
  };
}

/** The first line of a list below a video or in a tab: the heading with the number of the open items, then the button of
 * the closed ones. */
export function ListHead({
  name,
  count,
  closed,
  children,
}: {
  readonly name: "Issues" | "Comments";
  /** Null: the tab is the heading. */
  readonly count: number | null | undefined;
  readonly closed: ReactNode;
  /** At the end of the line. */
  readonly children?: ReactNode | null | undefined;
}) {
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-3">
      {count != null && (
        <Text variant="heading" as="h2">
          {name} ({String(count)})
        </Text>
      )}
      <span className={count == null ? "-ml-3 empty:hidden" : "-ml-2 empty:hidden"}>{closed}</span>
      <span className="ml-auto flex items-center gap-3">{children}</span>
    </div>
  );
}

/** What closed an issue: a person with an answer, or the version of a draft. */
export function Answer({
  capabilities,
  space,
  address,
  answer,
  time,
  ofProject,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly space: string;
  readonly address: string;
  readonly answer: IssueAnswer;
  /** The time of the close. */
  readonly time: string;
  /** In the list of a project: the text names the draft too. */
  readonly ofProject: boolean;
}) {
  return (
    <div className={`mt-1 text-[14px] ${BELOW}`}>
      {answer.kind === "person" ? (
        <MessageText text={answer.text} said={{ person: answer.person, platform: "web", time }} did="closed it" />
      ) : (
        <p className="m-0 text-kumo-default">
          {ofProject ? (
            <>
              The draft{" "}
              <DraftLink
                capabilities={capabilities}
                space={space}
                address={address}
                branch={answer.branch}
                name={answer.name}
              />{" "}
              fixed it in{" "}
            </>
          ) : (
            "Fixed in "
          )}
          <Link
            variant="plain"
            // Above the link of the whole row (`WHOLE_ROW`).
            className="relative"
            render={
              <InertiaLink
                capabilities={capabilities}
                to="/{space}/projects/{address}/history/{version}"
                params={{ space, address, version: answer.version }}
              />
            }
          >
            version {String(answer.version)}
          </Link>{" "}
          <span className="text-[13px] text-kumo-subtle">
            ·{" "}
            <time dateTime={time} title={shortTime(time)}>
              {day(time)}
            </time>
          </span>
        </p>
      )}
    </div>
  );
}

/** A closed issue on a published video: its paragraph, then its answer. */
export function ClosedRow({
  capabilities,
  codeMode,
  space,
  address,
  issue,
  video,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly codeMode: boolean;
  readonly space: string;
  readonly address: string;
  readonly issue: ClosedIssue;
  /** The video above the list. */
  readonly video: BelowVideo;
}) {
  const { answer, closed, place } = issue;
  return (
    <MessageText
      text={issue.text}
      said={issue}
      id={codeMode ? issue.id : null}
      mark={<Badge variant="secondary">Closed</Badge>}
      below={
        <div className="flex flex-col gap-1">
          {place == null ? <p className="m-0">{oldParagraph(issue)}</p> : <GoTo place={place} video={video} />}
          <Answer
            capabilities={capabilities}
            space={space}
            address={address}
            answer={answer}
            time={closed}
            ofProject={false}
          />
        </div>
      }
    />
  );
}
