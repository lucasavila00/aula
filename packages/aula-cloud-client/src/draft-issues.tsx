// The issues on the published videos that a draft is about: those that its publish closes, then the open ones whose
// sentence it changes or removes. The page of the draft has them in a tab. The page of a video of the draft has them
// below the comments on the draft, with all the open issues on that video.
import type { Capabilities } from "@beff/diy";
import { Badge, DropdownMenu, Empty, LayerCard } from "@cloudflare/kumo";
import type { ReactNode } from "react";

import type { ClipboardCapability, CloudInertiaCapability, TextsCapability } from "./capabilities.ts";
import { Watch } from "./changes.tsx";
import { ClosedList, useVideoIssues } from "./closed-issues.tsx";
import type { BranchProps, DraftIssue, VideoProps } from "./generated/contract.ts";
import { useClosing } from "./issues.tsx";
import { EmptyList, ListHead } from "./list-head.tsx";
import { Marked } from "./marked.tsx";
import { BELOW, ITEM, MessageText } from "./message.tsx";
import { MoreMenu } from "./more-menu.tsx";
import { PageButton } from "./page-button.tsx";
import { plural } from "./page-texts.ts";
import { usePromptDialog } from "./prompt-dialog.tsx";
import { issuePrompt, type PromptText } from "./prompts.ts";
import { matches } from "./search.ts";
import { type BelowVideo, GoTo } from "./way-back.tsx";

/** What the publish of a draft does to the issues on the published video, in one line below the title of the draft.
 * It goes to the tab **Issues**. */
export function DraftIssuesLine({
  capabilities,
  issues,
  href,
  onShow,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly issues: readonly DraftIssue[];
  /** The URL of the tab. */
  readonly href: string;
  /** Runs after a click that shows the tab. */
  readonly onShow: () => void;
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
    <PageButton
      capabilities={capabilities}
      onPush={onShow}
      variant="secondary"
      size="sm"
      className="mt-1 h-auto min-h-6.5 w-auto self-start text-left pointer-coarse:min-h-10"
      href={href}
    >
      {parts.join(" ")}
    </PageButton>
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
  words,
}: {
  /** What the draft does to the issue. */
  readonly does: string;
  readonly issue: DraftIssue;
  readonly video: BelowVideo | null | undefined;
  /** What plays the draft from the paragraph. */
  readonly play: ReactNode | null | undefined;
  /** The words of the search of the list. */
  readonly words?: readonly string[] | null | undefined;
}) {
  const said = <Marked text={`“${paragraph}”`} words={words} />;
  return (
    <div className="flex flex-col gap-1">
      <p className="m-0">
        On the published video{video == null ? ` “${title}”` : ""} · {does}
      </p>
      <div className={`flex flex-col items-start gap-1 ${BELOW}`}>
        {says?.kind === "changed" ? (
          <dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-1">
            <dt>Before</dt>
            <dd className="m-0">{said}</dd>
            <dt>After</dt>
            <dd className="m-0 text-kumo-default">
              <Marked text={`“${says.text}”`} words={words} />
            </dd>
          </dl>
        ) : (
          <p className="m-0">{said}</p>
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
  words,
  onAsk,
  onClose,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly codeMode: boolean;
  readonly draft: DraftOf;
  readonly archived: boolean;
  readonly issue: DraftIssue;
  readonly video?: BelowVideo | null | undefined;
  /** The words of the search of the list. */
  readonly words?: readonly string[] | null | undefined;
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
        words={words}
        id={codeMode ? issue.id : null}
        mark={done ? <Badge variant="secondary">Closed</Badge> : null}
        below={
          <OnPublished
            does={doesTo(issue, { closed: done, archived })}
            issue={issue}
            video={video}
            words={words}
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
        <Empty title={draft.state === "published" ? "This draft closed no issue" : "This draft closes no issue"} />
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

/** The texts of the row of an issue below the video of a draft. */
const textsOf = ({ text, person, paragraph, says }: DraftIssue): readonly string[] =>
  says?.kind === "changed" ? [text, person, paragraph, says.text] : [text, person, paragraph];

/** The issues on the published video, below the video of a draft: the open or the closed ones. */
export function DraftVideoIssues({
  capabilities,
  codeMode,
  draft,
  archived,
  closed,
  video,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability | TextsCapability>;
  readonly codeMode: boolean;
  readonly draft: DraftOf;
  /** The project is archived: nobody closes an issue. */
  readonly archived: boolean;
  readonly closed: VideoProps["closed"];
  readonly video: BelowVideo;
}) {
  const list = useVideoIssues(capabilities, closed);
  const { words } = list.search;
  const { close, dialog } = useClosing(capabilities, draft);
  const prompt = usePromptDialog(capabilities);
  const open = draft.issues.filter((issue) => matches(words, textsOf(issue)));
  return (
    <section aria-label="Issues" className="flex max-w-[880px] flex-col gap-6 upto640:gap-4">
      <ListHead heading="Issues" search={list.search} choice={list.choiceWith(open.length)}>
        {video.way.button}
      </ListHead>
      {list.closed != null ? (
        <ClosedList
          capabilities={capabilities}
          codeMode={codeMode}
          org={draft.org}
          address={draft.address}
          list={{ search: list.search, closed: list.closed }}
          video={video}
        />
      ) : open.length === 0 ? (
        <EmptyList search={list.search} what="open issue" title="No open issue" />
      ) : (
        <LayerCard render={<ul />}>
          {open.map((issue) => (
            <DraftIssueRow
              key={issue.id}
              capabilities={capabilities}
              codeMode={codeMode}
              draft={draft}
              archived={archived}
              issue={issue}
              video={video}
              words={words}
              onAsk={prompt.ask}
              onClose={() => {
                video.way.forget();
                close(draft.address, issue);
              }}
            />
          ))}
        </LayerCard>
      )}
      {list.controls}
      {prompt.dialog}
      {dialog}
    </section>
  );
}
