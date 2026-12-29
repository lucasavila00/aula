// The closed issues of a video: each has what closed it. The list only shows: nobody writes on a closed issue.
import type { Capabilities } from "@beff/diy";
import { LayerCard, Link } from "@cloudflare/kumo";
import { InertiaLink } from "aula-inertia/react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import type { ClosedIssue, ClosedIssues, IssueAnswer, IssueView } from "./generated/contract.ts";
import { DraftLink } from "./draft-link.tsx";
import { EmptyList, type ListChoice } from "./list-head.tsx";
import { RowPart } from "./link-row.tsx";
import { Marked } from "./marked.tsx";
import { BELOW, ITEM, MessageText } from "./message.tsx";
import { PageControls } from "./page-controls.tsx";
import { day, oldParagraph, shortTime } from "./page-texts.ts";
import { type ListSearch, SEARCH_VISIT, useServerChoice } from "./use-list-search.ts";
import { type BelowVideo, GoTo } from "./way-back.tsx";

/** The issues below a video: the choice between the open and the closed ones, the search, the closed ones, and the controls of
 * their pages. The page has all the open ones, so its parent searches them. The server searches the closed ones. */
export function useVideoIssues(
  capabilities: Capabilities<CloudInertiaCapability>,
  org: string,
  /** The link of the page of the video. */
  link: string,
  closed: ClosedIssues,
) {
  const { page } = closed;
  const show = (
    view: IssueView,
    q: string | null | undefined,
    cursor: string | null | undefined,
    how: typeof SEARCH_VISIT,
  ): void =>
    void capabilities.inertia.post(
      "/{org}/actions/issues/of-video",
      { org },
      { link, view, query: { q }, cursor },
      { only: ["closed"], ...how },
    );
  const view = page == null ? "open" : "closed";
  const { search, value, onChange } = useServerChoice("Search issues", view, (ask, how) =>
    show(ask.view, ask.q, null, how),
  );
  return {
    search,
    /** Null: the list shows the open issues. */
    closed: page?.items,
    /** `open`: the number of the open issues that the search keeps. */
    choiceWith: (open: number): ListChoice<IssueView> => ({
      name: "Which issues",
      value,
      options: [
        { id: "open", word: "Open", count: open },
        { id: "closed", word: "Closed", count: closed.count },
      ],
      onChange,
    }),
    controls:
      page == null ? null : (
        <PageControls page={page} onCursor={(cursor) => show(view, search.query.q, cursor, SEARCH_VISIT)} />
      ),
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
  words,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly address: string;
  readonly answer: IssueAnswer;
  /** The time of the close. */
  readonly time: string;
  /** In the list of a project: the text names the draft too. */
  readonly ofProject: boolean;
  /** The words of the search of the list. */
  readonly words?: readonly string[] | null | undefined;
}) {
  return (
    <div className={`mt-1 text-[14px] ${BELOW}`}>
      {answer.kind === "person" ? (
        <MessageText
          text={answer.text}
          said={{ person: answer.person, platform: "web", time }}
          did="closed it"
          words={words}
        />
      ) : (
        <p className="m-0 text-kumo-default">
          {ofProject ? (
            <>
              The draft{" "}
              <RowPart inText>
                <DraftLink
                  capabilities={capabilities}
                  org={org}
                  address={address}
                  branch={answer.branch}
                  name={answer.name}
                  words={words}
                />
              </RowPart>{" "}
              fixed it in{" "}
            </>
          ) : (
            "Fixed in "
          )}
          <RowPart inText>
            <Link
              variant="plain"
              render={
                <InertiaLink
                  capabilities={capabilities}
                  to="/{org}/projects/{address}/history/{version}"
                  params={{ org, address, version: answer.version }}
                />
              }
            >
              <Marked text={`version ${String(answer.version)}`} words={words} />
            </Link>
          </RowPart>{" "}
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
function ClosedRow({
  capabilities,
  codeMode,
  org,
  address,
  issue,
  video,
  words,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly codeMode: boolean;
  readonly org: string;
  readonly address: string;
  readonly issue: ClosedIssue;
  /** The video above the list. */
  readonly video: BelowVideo;
  /** The words of the search of the list. */
  readonly words?: readonly string[] | null | undefined;
}) {
  const { answer, closed, place } = issue;
  return (
    <MessageText
      text={issue.text}
      said={issue}
      id={codeMode ? issue.id : null}
      words={words}
      below={
        <div className="flex flex-col gap-1">
          <p className="m-0">
            <Marked text={place == null ? oldParagraph(issue) : `“${issue.paragraph}”`} words={words} />
          </p>
          <GoTo place={place} video={video} />
          <Answer
            capabilities={capabilities}
            org={org}
            address={address}
            answer={answer}
            time={closed}
            ofProject={false}
            words={words}
          />
        </div>
      }
    />
  );
}

/** The page of the closed issues of a video. */
export function ClosedList({
  list: { search, closed },
  ...row
}: Omit<Parameters<typeof ClosedRow>[0], "issue" | "words"> & {
  readonly list: { readonly search: ListSearch; readonly closed: readonly ClosedIssue[] };
}) {
  if (closed.length === 0) return <EmptyList search={search} what="closed issue" title="No closed issue" />;
  return (
    <LayerCard render={<ul />}>
      {closed.map((issue) => (
        <li key={issue.id} className={`px-4 py-3 ${ITEM}`}>
          <ClosedRow {...row} issue={issue} words={search.words} />
        </li>
      ))}
    </LayerCard>
  );
}
