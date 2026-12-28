// The closed issues of a video: each has what closed it. The list only
// shows: nobody writes on a closed issue.
import type { Capabilities } from "@beff/diy";
import { Link } from "@cloudflare/kumo";
import { InertiaLink, useAction } from "aula-inertia/react";
import { useRemember } from "@inertiajs/react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import type { ClosedIssue, ClosedIssues, IssueAnswer } from "./generated/contract.ts";
import { DraftLink } from "./draft-link.tsx";
import type { ListChoice } from "./list-head.tsx";
import { BELOW, MessageText } from "./message.tsx";
import { PageControls } from "./page-controls.tsx";
import { day, oldParagraph, shortTime } from "./page-texts.ts";
import { type BelowVideo, GoTo } from "./way-back.tsx";

/** The choice between the open and the closed issues of a video, the closed ones, and the controls of their pages. The
 * server gives the closed ones when a person chooses them. */
export function useClosedList(
  capabilities: Capabilities<CloudInertiaCapability>,
  org: string,
  /** The link of the page of the video. */
  link: string,
  closed: ClosedIssues,
) {
  const [chosen, setChosen] = useRemember<"open" | "closed">("open", "issues");
  const show = useAction(capabilities, "/{org}/actions/issues/closed", { org });
  const read = (cursor: string | null | undefined): void =>
    void show.submit(
      { link, cursor },
      { only: ["closed"], preserveScroll: true, preserveState: true, onSuccess: () => setChosen("closed") },
    );
  const page = chosen === "closed" ? closed.page : null;
  return {
    /** Null: the list shows the open issues. */
    items: page?.items,
    choiceWith: (open: number, count: number): ListChoice<"open" | "closed"> => ({
      name: "Which issues",
      value: page == null ? "open" : "closed",
      options: [
        { id: "open", word: "Open", count: open },
        { id: "closed", word: "Closed", count },
      ],
      onChange: (next) => {
        if (next === "open") setChosen("open");
        else read(null);
      },
    }),
    controls: page == null ? null : <PageControls page={page} onCursor={read} />,
  };
}

/** What closed an issue: a person with an answer, or the version of a draft. */
export function Answer({
  capabilities,
  org,
  address,
  answer,
  time,
  ofProject,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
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
                org={org}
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
                to="/{org}/projects/{address}/history/{version}"
                params={{ org, address, version: answer.version }}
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
  org,
  address,
  issue,
  video,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly codeMode: boolean;
  readonly org: string;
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
      below={
        <div className="flex flex-col gap-1">
          {place == null ? <p className="m-0">{oldParagraph(issue)}</p> : <GoTo place={place} video={video} />}
          <Answer
            capabilities={capabilities}
            org={org}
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
