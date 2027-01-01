// The list of the tab Issues. In a project it has the open or the closed issues on all its videos. On the home page it has the
// open ones of all the projects. The server gives each list in pages (ADR 52).
import type { Capabilities } from "@beff/diy";

import type {
  CalendarCapability,
  ClipboardCapability,
  CloudInertiaCapability,
  TextsCapability,
} from "./capabilities.ts";
import { answerOf, ISSUE_VIEWS } from "./closed-issues.tsx";
import type { Feedback } from "./feedback-item.tsx";
import { FeedbackList } from "./feedback-list.tsx";
import type { IssuesProps, ListedIssue, Right } from "./generated/contract.ts";
import { feedbackOf, useClosing } from "./issues.tsx";
import { EmptyList, ListHead } from "./list-head.tsx";
import { PageControls } from "./page-controls.tsx";
import { usePromptDialog } from "./prompt-dialog.tsx";
import { issuePrompt } from "./prompts.ts";
import { useServerList } from "./use-list-search.ts";
import { fill } from "aula-ui/ui-catalog";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** The video and the sentence of an issue. When the published version has the sentence, the video is a link. */
function placeOf({ projectName, title, at, paragraph }: ListedIssue, ofProject: boolean): Feedback["place"] {
  const project = ofProject ? null : projectName;
  if (at.kind === "sentence") {
    return {
      video: { project, title, seconds: at.seconds, href: at.link },
      sentence: { kind: "says", text: paragraph },
    };
  }
  const deleted = at.kind === "noVideo";
  return { video: { project, title, deleted }, sentence: { kind: deleted ? "says" : "said", text: paragraph } };
}

export function ProjectIssues({
  capabilities,
  strings,
  codeMode,
  org,
  address,
  archived,
  rights,
  counts,
  issues,
}: Pick<IssuesProps, "issues"> & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<
    CloudInertiaCapability | ClipboardCapability | TextsCapability | CalendarCapability
  >;
  readonly codeMode: boolean;
  readonly org: string;
  /** The project of the list. Null: the list has the open issues of all the projects. */
  readonly address: string | null | undefined;
  /** The project is archived: nobody writes an issue. */
  readonly archived: boolean;
  readonly rights: readonly Right[];
  /** The numbers of the choice between the open and the closed ones. Null: the list has only the open ones. */
  readonly counts?: Pick<IssuesProps, "open" | "closed"> | null | undefined;
}) {
  const { close, dialog } = useClosing(capabilities, strings, { org });
  const prompt = usePromptDialog(capabilities, strings);
  const {
    search,
    shown: view,
    onCursor,
    ...choice
  } = useServerList(capabilities, {
    name: strings.issues.search,
    views: ISSUE_VIEWS,
    only: ["issues", "open", "closed", "project", "openItems"],
  });
  const menuOf = (issue: ListedIssue): Feedback["menu"] => {
    const said = issue.at.kind === "sentence" ? "inVideo" : "gone";
    const ask = {
      name: strings.prompts.askAgent,
      onClick: () => prompt.ask(issuePrompt(strings, { org, address: issue.address }, issue, said)),
    };
    const closeIt = { name: strings.feedback.close, onClick: () => close(issue.address, issue) };
    return {
      label: fill(strings.issues.more, { person: issue.person }),
      // The agent can do nothing for an issue whose video is deleted.
      items: issue.at.kind === "noVideo" ? [closeIt] : [ask, closeIt],
    };
  };
  return (
    <section aria-label={strings.issues.issues} className="flex max-w-[880px] flex-col gap-6 upto640:gap-4">
      <ListHead
        strings={strings}
        search={search}
        choice={
          counts == null
            ? null
            : {
                ...choice,
                name: strings.issues.which,
                options: [
                  { id: "open", word: strings.issues.views.open, count: counts.open },
                  { id: "closed", word: strings.issues.views.closed, count: counts.closed },
                ],
              }
        }
      />
      {issues.items.length === 0 ? (
        <EmptyList
          strings={strings}
          search={search}
          title={strings.issues.none[view]}
          description={
            view === "closed" || archived
              ? null
              : strings.issues.writeInVideo
          }
        />
      ) : (
        <FeedbackList
          capabilities={capabilities}
          strings={strings}
          codeMode={codeMode}
          words={search.words}
          items={issues.items.map((issue) => ({
            ...feedbackOf({ org, address: issue.address }, issue),
            place: placeOf(issue, address != null),
            drafts: issue.state.kind === "open" ? issue.state.drafts : null,
            answers: issue.state.kind === "closed" ? [answerOf(issue.state.answer, issue.state.time, true)] : null,
            menu: !rights.includes("closeIssue") || issue.state.kind === "closed" ? null : menuOf(issue),
          }))}
        />
      )}
      <PageControls strings={strings} page={issues} onCursor={onCursor} />
      {prompt.dialog}
      {dialog}
    </section>
  );
}
