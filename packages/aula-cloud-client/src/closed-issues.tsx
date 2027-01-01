// The closed issues of a video: each has what closed it. The list only shows: nobody writes on a closed issue.
import type { Capabilities } from "@beff/diy";

import type { CalendarCapability, CloudInertiaCapability } from "./capabilities.ts";
import type { FeedbackAnswer } from "./feedback-item.tsx";
import { FeedbackList } from "./feedback-list.tsx";
import type { ClosedIssue, ClosedIssues, IssueAnswer, IssueView } from "./generated/contract.ts";
import { EmptyList, type ListChoice } from "./list-head.tsx";
import { PageControls } from "./page-controls.tsx";
import { type ListSearch, useServerList } from "./use-list-search.ts";
import { type BelowVideo, goToOf } from "./way-back.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** The filter of each list of issues and of comments, the default first. */
export const ISSUE_VIEWS = ["open", "closed"] as const satisfies readonly IssueView[];

/** The issues below a video: the choice between the open and the closed ones, the search, the closed ones, and the controls of
 * their pages. The page has all the open ones, so its parent searches them. The server searches the closed ones. */
export function useVideoIssues(
  capabilities: Capabilities<CloudInertiaCapability>,
  strings: CloudStrings,
  { count, page }: ClosedIssues,
) {
  const { search, value, onChange, onCursor } = useServerList(capabilities, {
    name: strings.issues.search,
    views: ISSUE_VIEWS,
    only: ["closed"],
  });
  return {
    search,
    /** Null: the list shows the open issues. */
    closed: page?.items,
    /** `open`: the number of the open issues that the search keeps. */
    choiceWith: (open: number): ListChoice<IssueView> => ({
      name: strings.issues.which,
      value,
      options: [
        { id: "open", word: strings.issues.views.open, count: open },
        { id: "closed", word: strings.issues.views.closed, count },
      ],
      onChange,
    }),
    controls: page == null ? null : <PageControls strings={strings} page={page} onCursor={onCursor} />,
  };
}

/** What closed an issue at `time`: a person with an answer, or the version of a draft. */
export function answerOf(
  answer: IssueAnswer,
  time: string,
  /** In the list of a project: the text names the draft too. */
  ofProject: boolean,
): FeedbackAnswer {
  if (answer.kind === "person") {
    const { person, text } = answer;
    return { kind: "text", text, person, platform: "web", time, did: "close", revision: null };
  }
  const { version, branch, name } = answer;
  return { kind: "version", version, time, draft: ofProject ? { branch, name } : null };
}

/** The page of the closed issues of a video. */
export function ClosedList({
  capabilities,
  strings,
  codeMode,
  org,
  address,
  search,
  closed,
  video,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly codeMode: boolean;
  readonly org: string;
  readonly address: string;
  readonly search: ListSearch;
  readonly closed: readonly ClosedIssue[];
  /** The video above the list. */
  readonly video: BelowVideo;
}) {
  if (closed.length === 0) return <EmptyList strings={strings} search={search} title={strings.issues.none.closed} />;
  return (
    <FeedbackList
      capabilities={capabilities}
      strings={strings}
      codeMode={codeMode}
      words={search.words}
      items={closed.map(({ id, text, person, platform, time, paragraph, place, answer, closed: closedAt }) => ({
        id,
        org,
        address,
        text,
        person,
        platform,
        time,
        place: {
          sentence: { kind: place == null ? "said" : "says", text: paragraph },
          goTo: goToOf(strings, place, video),
        },
        answers: [answerOf(answer, closedAt, false)],
      }))}
    />
  );
}
