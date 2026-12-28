// The issues on all the videos of a project: the list of the tab Issues. It has the open or the closed ones. The server
// gives each list in pages (ADR 52).
import type { Capabilities } from "@beff/diy";
import { Badge, DropdownMenu, Empty, LayerCard, Tabs } from "@cloudflare/kumo";
import { InertiaLink } from "aula-inertia/react";
import { clockOf } from "aula-ui/clock";

import type { ClipboardCapability, CloudInertiaCapability } from "./capabilities.ts";
import { Answer } from "./closed-issues.tsx";
import { DraftLink } from "./draft-link.tsx";
import type { IssuesProps, IssueView, ListedIssue } from "./generated/contract.ts";
import { useClosing } from "./issues.tsx";
import { ITEM, MessageText } from "./message.tsx";
import { MoreMenu } from "./more-menu.tsx";
import { PageControls } from "./page-controls.tsx";
import { oldParagraph } from "./page-texts.ts";
import { WHOLE_ROW } from "./part.tsx";
import { usePromptDialog } from "./prompt-dialog.tsx";
import { issuePrompt } from "./prompts.ts";

/** The name of a view and the number of its issues. */
const viewLabel = (name: string, count: number) => (
  <span className="flex items-center gap-2">
    {name}
    <Badge variant="outline">{count}</Badge>
  </span>
);

/** The video and the sentence of an issue. When the published version has the sentence, the video is the link of the whole
 * row. */
function Place({
  capabilities,
  issue: { title, at, paragraph },
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly issue: ListedIssue;
}) {
  if (at.kind === "sentence") {
    return (
      <>
        <p className="m-0">
          <InertiaLink
            capabilities={capabilities}
            href={at.link}
            className={`font-medium text-kumo-default ${WHOLE_ROW}`}
          >
            {title}
            {at.seconds != null && ` · ${clockOf(at.seconds)}`}
          </InertiaLink>
        </p>
        <p className="m-0">“{paragraph}”</p>
      </>
    );
  }
  return (
    <>
      <p className="m-0">
        <span className="font-medium text-kumo-default">{title}</span> ·{" "}
        <span className="text-kumo-warning">
          {at.kind === "noVideo" ? "This video is deleted" : "The video does not have the sentence any more"}
        </span>
      </p>
      <p className="m-0">{oldParagraph({ paragraph })}</p>
    </>
  );
}

/** What closes an open issue, or what closed it. */
function Closing({
  capabilities,
  org,
  address,
  state,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly address: string;
  readonly state: ListedIssue["state"];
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
      />
    );
  }
  return state.drafts.map(({ branch, name }) => (
    <p key={branch} className="m-0">
      The draft <DraftLink capabilities={capabilities} org={org} address={address} branch={branch} name={name} /> closes
      it when it is published.
    </p>
  ));
}

export function ProjectIssues({
  capabilities,
  codeMode,
  org,
  address,
  archived,
  open,
  closed,
  view,
  issues,
}: Pick<IssuesProps, "closed" | "view" | "issues"> & {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability>;
  readonly codeMode: boolean;
  readonly org: string;
  readonly address: string;
  /** The project is archived: nobody writes or closes an issue. */
  readonly archived: boolean;
  /** The number of the open issues. */
  readonly open: number;
}) {
  const { close, dialog } = useClosing(capabilities, { org, address }, () => undefined);
  const prompt = usePromptDialog(capabilities);
  const show = (next: IssueView, cursor: string | null | undefined): void =>
    void capabilities.inertia.post(
      "/{org}/actions/issues/show",
      { org },
      { address, view: next, cursor },
      { only: ["issues", "view", "closed", "project"], preserveState: true },
    );
  return (
    <section aria-label="Issues" className="flex max-w-[880px] flex-col gap-4">
      <Tabs
        variant="segmented"
        aria-label="Which issues"
        className="self-start"
        value={view}
        onValueChange={(next) => show(next === "closed" ? "closed" : "open", null)}
        tabs={[
          { value: "open", label: viewLabel("Open", open) },
          { value: "closed", label: viewLabel("Closed", closed) },
        ]}
      />
      {issues.items.length === 0 ? (
        <Empty
          title={view === "open" ? "No open issue" : "No closed issue"}
          {...(view === "closed" || archived
            ? {}
            : {
                description:
                  "An issue asks for a change of a video. To write one, open the video and press the speech balloon in its controls.",
              })}
        />
      ) : (
        <LayerCard render={<ul />}>
          {issues.items.map((issue) => (
            <li
              key={issue.id}
              className={`relative px-4 py-3 ${ITEM} ${issue.at.kind === "sentence" ? "hover:bg-kumo-tint" : ""}`}
            >
              <MessageText
                text={issue.text}
                said={issue}
                id={codeMode ? issue.id : null}
                below={
                  <div className="flex flex-col gap-1">
                    <Place capabilities={capabilities} issue={issue} />
                    <Closing capabilities={capabilities} org={org} address={address} state={issue.state} />
                  </div>
                }
                menu={
                  archived || issue.state.kind === "closed" ? null : (
                    <span className="relative flex">
                      <MoreMenu name={`the issue of ${issue.person}`}>
                        {issue.at.kind !== "noVideo" && (
                          <DropdownMenu.Item
                            onClick={() =>
                              prompt.ask(
                                issuePrompt(
                                  { org, address },
                                  issue,
                                  issue.at.kind === "sentence" ? "in the video" : "gone",
                                ),
                              )
                            }
                          >
                            Ask agent
                          </DropdownMenu.Item>
                        )}
                        <DropdownMenu.Item onClick={() => close(issue)}>Close</DropdownMenu.Item>
                      </MoreMenu>
                    </span>
                  )
                }
              />
            </li>
          ))}
        </LayerCard>
      )}
      <PageControls page={issues} onCursor={(cursor) => show(view, cursor)} />
      {prompt.dialog}
      {dialog}
    </section>
  );
}
