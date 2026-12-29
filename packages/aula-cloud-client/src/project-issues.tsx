// The list of the tab Issues. In a project it has the open or the closed issues on all its videos. On the home page it has the
// open ones of all the projects. The server gives each list in pages (ADR 52).
import type { Capabilities } from "@beff/diy";
import { DropdownMenu, LayerCard } from "@cloudflare/kumo";
import { InertiaLink } from "aula-inertia/react";
import { clockOf } from "aula-ui/clock";

import type { ClipboardCapability, CloudInertiaCapability } from "./capabilities.ts";
import { Answer } from "./closed-issues.tsx";
import { DraftLink } from "./draft-link.tsx";
import type { IssuesProps, IssueView, ListedIssue } from "./generated/contract.ts";
import { useClosing } from "./issues.tsx";
import { EmptyList, ListHead } from "./list-head.tsx";
import { Marked } from "./marked.tsx";
import { ITEM, MessageText } from "./message.tsx";
import { MoreMenu } from "./more-menu.tsx";
import { PageControls } from "./page-controls.tsx";
import { oldParagraph } from "./page-texts.ts";
import { WHOLE_ROW } from "./part.tsx";
import { usePromptDialog } from "./prompt-dialog.tsx";
import { issuePrompt } from "./prompts.ts";
import { type SEARCH_VISIT, useServerChoice } from "./use-list-search.ts";

/** The issues of a list: of one project, or of all of them. Then a row has the name of its project. */
type Scope = "project" | "all";

/** The video and the sentence of an issue. When the published version has the sentence, the video is the link of the whole
 * row. */
function Place({
  capabilities,
  issue: { projectName, title, at, paragraph },
  scope,
  words,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly issue: ListedIssue;
  readonly scope: Scope;
  /** The words of the search of the list. */
  readonly words?: readonly string[] | null | undefined;
}) {
  const project = scope === "all" && (
    <>
      <Marked text={projectName} words={words} /> ·{" "}
    </>
  );
  if (at.kind === "sentence") {
    return (
      <>
        <p className="m-0">
          {project}
          <InertiaLink
            capabilities={capabilities}
            href={at.link}
            className={`font-medium text-kumo-default ${WHOLE_ROW}`}
          >
            <Marked text={title} words={words} />
            {at.seconds != null && ` · ${clockOf(at.seconds)}`}
          </InertiaLink>
        </p>
        <p className="m-0">
          <Marked text={`“${paragraph}”`} words={words} />
        </p>
      </>
    );
  }
  return (
    <>
      <p className="m-0">
        {project}
        <span className="font-medium text-kumo-default">
          <Marked text={title} words={words} />
        </span>{" "}
        ·{" "}
        <span className="text-kumo-warning">
          {at.kind === "noVideo" ? "This video is deleted" : "The video does not have the sentence any more"}
        </span>
      </p>
      <p className="m-0">
        <Marked text={oldParagraph({ paragraph })} words={words} />
      </p>
    </>
  );
}

/** What closes an open issue, or what closed it. */
function Closing({
  capabilities,
  org,
  address,
  state,
  words,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly address: string;
  readonly state: ListedIssue["state"];
  /** The words of the search of the list. */
  readonly words?: readonly string[] | null | undefined;
}) {
  if (state.kind === "closed") {
    return (
      <Answer
        capabilities={capabilities}
        org={org}
        address={address}
        answer={state.answer}
        time={state.time}
        ofProject
        words={words}
      />
    );
  }
  return state.drafts.map(({ branch, name }) => (
    <p key={branch} className="m-0">
      The draft{" "}
      <DraftLink capabilities={capabilities} org={org} address={address} branch={branch} name={name} words={words} />{" "}
      closes it when it is published.
    </p>
  ));
}

export function ProjectIssues({
  capabilities,
  codeMode,
  org,
  address,
  archived,
  counts,
  view,
  issues,
}: Pick<IssuesProps, "view" | "issues"> & {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability>;
  readonly codeMode: boolean;
  readonly org: string;
  /** The project of the list. Null: the list has the open issues of all the projects. */
  readonly address: string | null | undefined;
  /** The project is archived: nobody writes or closes an issue. */
  readonly archived: boolean;
  /** The numbers of the choice between the open and the closed ones. Null: the list has only the open ones. */
  readonly counts?: Pick<IssuesProps, "open" | "closed"> | null | undefined;
}) {
  const { close, dialog } = useClosing(capabilities, { org });
  const prompt = usePromptDialog(capabilities);
  const show = (
    next: IssueView,
    q: string | null | undefined,
    cursor: string | null | undefined,
    how: typeof SEARCH_VISIT | { readonly preserveState: true },
  ): void =>
    void capabilities.inertia.post(
      "/{org}/actions/issues/show",
      { org },
      { address, view: next, query: { q }, cursor },
      { only: ["issues", "view", "open", "closed", "project", "openItems"], ...how },
    );
  const { search, ...choice } = useServerChoice("Search issues", view, (ask, how) => show(ask.view, ask.q, null, how));
  const { words } = search;
  return (
    <section aria-label="Issues" className="flex max-w-[880px] flex-col gap-6 upto640:gap-4">
      <ListHead
        search={search}
        choice={
          counts == null
            ? null
            : {
                ...choice,
                name: "Which issues",
                options: [
                  { id: "open", word: "Open", count: counts.open },
                  { id: "closed", word: "Closed", count: counts.closed },
                ],
              }
        }
      />
      {issues.items.length === 0 ? (
        <EmptyList
          search={search}
          what={`${view} issue`}
          title={`No ${view} issue`}
          description={
            view === "closed" || archived
              ? null
              : "To write one, open a video and press the speech balloon in its controls."
          }
        />
      ) : (
        <LayerCard render={<ul />}>
          {issues.items.map((issue) => (
            <li
              key={issue.id}
              className={`relative isolate px-4 py-3 ${ITEM} ${issue.at.kind === "sentence" ? "hover:bg-kumo-tint" : ""}`}
            >
              <MessageText
                text={issue.text}
                said={issue}
                words={words}
                id={codeMode ? issue.id : null}
                below={
                  <div className="flex flex-col gap-1">
                    <Place
                      capabilities={capabilities}
                      issue={issue}
                      scope={address == null ? "all" : "project"}
                      words={words}
                    />
                    <Closing
                      capabilities={capabilities}
                      org={org}
                      address={issue.address}
                      state={issue.state}
                      words={words}
                    />
                  </div>
                }
                menu={
                  archived || issue.state.kind === "closed" ? null : (
                    <span
                      // Above the link of the whole row (`WHOLE_ROW`), which is after it.
                      className="relative z-1 flex"
                    >
                      <MoreMenu name={`the issue of ${issue.person}`}>
                        {issue.at.kind !== "noVideo" && (
                          <DropdownMenu.Item
                            onClick={() =>
                              prompt.ask(
                                issuePrompt(
                                  { org, address: issue.address },
                                  issue,
                                  issue.at.kind === "sentence" ? "in the video" : "gone",
                                ),
                              )
                            }
                          >
                            Ask agent
                          </DropdownMenu.Item>
                        )}
                        <DropdownMenu.Item onClick={() => close(issue.address, issue)}>Close</DropdownMenu.Item>
                      </MoreMenu>
                    </span>
                  )
                }
              />
            </li>
          ))}
        </LayerCard>
      )}
      <PageControls page={issues} onCursor={(cursor) => show(view, search.query.q, cursor, { preserveState: true })} />
      {prompt.dialog}
      {dialog}
    </section>
  );
}
