// The issues on the published videos that a draft is about: those that its publish closes, then the open ones whose
// sentence it changes or removes. The page of the draft has them in a tab. The page of a video of the draft has them
// below the comments on the draft, with all the open issues on that video.
import type { Capabilities } from "@beff/diy";
import { Badge, Button, DropdownMenu, Empty, LayerCard } from "@cloudflare/kumo";
import type { ReactNode } from "react";

import type { ClipboardCapability, CloudInertiaCapability } from "./capabilities.ts";
import { Watch } from "./changes.tsx";
import { ClosedRow, useClosedList } from "./closed-issues.tsx";
import type { BranchProps, DraftIssue, VideoProps } from "./generated/contract.ts";
import { textsOfIssue, useClosing } from "./issues.tsx";
import { EmptyList, ListHead } from "./list-head.tsx";
import { BELOW, ITEM, MessageText } from "./message.tsx";
import { MoreMenu } from "./more-menu.tsx";
import { plural } from "./page-texts.ts";
import { usePromptDialog } from "./prompt-dialog.tsx";
import { issuePrompt, type PromptText } from "./prompts.ts";
import { searchList } from "./search.ts";
import { useListSearch } from "./use-list-search.ts";
import { type BelowVideo, GoTo } from "./way-back.tsx";

/** What the publish of a draft does to the issues on the published video, in one line below the title of the draft.
 * It goes to the tab **Issues**. */
export function DraftIssuesLine({
  issues,
  onIssues,
}: {
  readonly issues: readonly DraftIssue[];
  /** Shows the tab. */
  readonly onIssues: () => void;
}) {
  const closes = issues.filter((one) => one.closes).length;
  const others = issues.length - closes;
  const other = closes === 0 ? "" : "other ";
  const parts = [
    ...(closes === 0 ? [] : [`Publishing closes ${plural(closes, "issue", "issues")}.`]),
    ...(others === 0
      ? []
      : [plural(others, `${other}issue is on a part that changes.`, `${other}issues are on parts that change.`)]),
  ];
  if (parts.length === 0) return null;
  return (
    <Button
      variant="secondary"
      size="sm"
      className="mt-1 h-auto min-h-6.5 w-auto self-start text-left pointer-coarse:min-h-10"
      onClick={onIssues}
    >
      {parts.join(" ")}
    </Button>
  );
}

/** What the draft does to an issue on the published video, or to its paragraph. */
function doesTo({ closes, says }: DraftIssue, { closed, archived }: { closed: boolean; archived: boolean }): string {
  if (closed) return "closed by this version";
  // Nobody publishes a draft of an archived project.
  if (closes) return archived ? "fixed by this draft" : "closes when you publish";
  if (says == null) return "an older version said this part";
  if (says.kind === "same") return "the draft keeps this part";
  return says.kind === "changed" ? "the draft changes this part" : "the draft removes this part";
}

/** What an issue on the published video is about: what the draft does to it, its paragraph, and what the draft says
 * in the place of the paragraph. */
function OnPublished({
  does,
  issue: { title, paragraph, says },
  video,
  play,
}: {
  /** What the draft does to the issue. */
  readonly does: string;
  readonly issue: DraftIssue;
  readonly video: BelowVideo | null | undefined;
  /** What plays the draft from the paragraph. */
  readonly play: ReactNode | null | undefined;
}) {
  return (
    <div className="flex flex-col gap-1">
      <p className="m-0">
        On the published video{video == null ? ` “${title}”` : ""} · {does}
      </p>
      <div className={`flex flex-col items-start gap-1 ${BELOW}`}>
        {says?.kind === "changed" ? (
          <dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-1">
            <dt>Before</dt>
            <dd className="m-0">“{paragraph}”</dd>
            <dt>After</dt>
            <dd className="m-0 text-kumo-default">“{says.text}”</dd>
          </dl>
        ) : (
          <p className="m-0">“{paragraph}”</p>
        )}
        {says?.kind === "gone" && <p className="m-0 text-kumo-default">The draft does not say this any more.</p>}
        {play}
      </div>
    </div>
  );
}

/** The draft of a list. */
type DraftOf = Pick<BranchProps, "org" | "address" | "branch" | "state" | "issues">;

/** One issue of the list. */
function DraftIssueRow({
  capabilities,
  codeMode,
  draft: { org, address, branch, state },
  archived,
  issue,
  video,
  onAsk,
  onClose,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly codeMode: boolean;
  readonly draft: DraftOf;
  readonly archived: boolean;
  readonly issue: DraftIssue;
  readonly video?: BelowVideo | null | undefined;
  /** Opens the dialog of a prompt. */
  readonly onAsk: (prompt: PromptText) => void;
  /** Closes the issue. Null: the menu has no such item. */
  readonly onClose?: (() => void) | null | undefined;
}) {
  const { says } = issue;
  const done = issue.closes && state === "published";
  const at = says == null || says.kind === "gone" ? null : says;
  const asks = state === "open" && (video != null || !issue.closes);
  return (
    <li className={`px-4 py-3 ${ITEM}`}>
      <MessageText
        text={issue.text}
        said={issue}
        id={codeMode ? issue.id : null}
        mark={done ? <Badge variant="secondary">Closed</Badge> : null}
        below={
          <OnPublished
            does={doesTo(issue, { closed: done, archived })}
            issue={issue}
            video={video}
            play={
              at == null ? null : video == null ? (
                <Watch capabilities={capabilities} link={at.link} />
              ) : (
                <GoTo place={at} video={video} />
              )
            }
          />
        }
        menu={
          archived || done || !(asks || onClose != null) ? null : (
            <MoreMenu name={`the issue of ${issue.person}`}>
              {asks && (
                <DropdownMenu.Item
                  onClick={() =>
                    onAsk(issuePrompt({ org, address, branch }, issue, says?.kind === "same" ? "in the video" : "gone"))
                  }
                >
                  Ask agent
                </DropdownMenu.Item>
              )}
              {onClose != null && <DropdownMenu.Item onClick={onClose}>Close</DropdownMenu.Item>}
            </MoreMenu>
          )
        }
      />
    </li>
  );
}

/** The tab **Issues** of a draft. */
export function DraftIssues({
  capabilities,
  codeMode,
  draft,
  archived,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability>;
  readonly codeMode: boolean;
  readonly draft: DraftOf;
  /** The project is archived: nobody closes an issue. */
  readonly archived: boolean;
}) {
  const { ask, dialog } = usePromptDialog(capabilities);
  return (
    <section aria-label="Issues" className="max-w-[880px]">
      {draft.issues.length === 0 ? (
        <Empty
          title={draft.state === "published" ? "This draft closed no issue" : "This draft closes no issue"}
          {...(draft.state === "open" && !archived
            ? { description: "When the draft does what an issue asks, your agent puts the issue here." }
            : {})}
        />
      ) : (
        <LayerCard render={<ul />}>
          {draft.issues.map((issue) => (
            <DraftIssueRow
              key={issue.id}
              draft={draft}
              issue={issue}
              capabilities={capabilities}
              codeMode={codeMode}
              archived={archived}
              onAsk={ask}
            />
          ))}
        </LayerCard>
      )}
      {dialog}
    </section>
  );
}

/** The issues on the published video, below the video of a draft: the open or the closed ones. */
export function DraftVideoIssues({
  capabilities,
  codeMode,
  draft,
  archived,
  closed,
  video,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability>;
  readonly codeMode: boolean;
  readonly draft: DraftOf;
  /** The project is archived: nobody closes an issue. */
  readonly archived: boolean;
  readonly closed: VideoProps["closed"];
  readonly video: BelowVideo;
}) {
  const list = useClosedList(capabilities, draft.org, video.link, closed);
  const { close, dialog } = useClosing(capabilities, draft);
  const search = useListSearch("Search issues");
  const open = searchList(draft.issues, textsOfIssue, search.text);
  const closedOnes = list.items == null ? null : searchList(list.items, textsOfIssue, search.text);
  const prompt = usePromptDialog(capabilities);
  return (
    <section aria-label="Issues" className="flex max-w-[880px] flex-col gap-6 upto640:gap-4">
      <ListHead
        heading="Issues"
        search={search}
        choice={list.choiceWith(open.length, closedOnes?.length ?? closed.count)}
      >
        {video.way.button}
      </ListHead>
      {(closedOnes ?? open).length === 0 ? (
        <EmptyList
          search={search}
          what={closedOnes == null ? "open issue" : "closed issue"}
          title={closedOnes == null ? "No open issue" : "No closed issue"}
        />
      ) : (
        <LayerCard render={<ul />}>
          {(closedOnes == null ? open : []).map((issue) => (
            <DraftIssueRow
              key={issue.id}
              capabilities={capabilities}
              codeMode={codeMode}
              draft={draft}
              archived={archived}
              issue={issue}
              video={video}
              onAsk={prompt.ask}
              onClose={() => {
                video.way.forget();
                close(issue);
              }}
            />
          ))}
          {closedOnes?.map((issue) => (
            <li key={issue.id} className={`px-4 py-3 ${ITEM}`}>
              <ClosedRow
                capabilities={capabilities}
                codeMode={codeMode}
                org={draft.org}
                address={draft.address}
                issue={issue}
                video={video}
              />
            </li>
          ))}
        </LayerCard>
      )}
      {list.controls}
      {prompt.dialog}
      {dialog}
    </section>
  );
}
