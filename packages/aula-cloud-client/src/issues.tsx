// The issues of a published video, in the list below it. The closed ones are in closed-issues.tsx, the list of a project
// is in project-issues.tsx, and the issues that a draft closes are in draft-issues.tsx.
import type { Capabilities } from "@beff/diy";
import { Badge, DropdownMenu, LayerCard, Text } from "@cloudflare/kumo";
import { PlayIcon } from "@phosphor-icons/react";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { useState } from "react";

import type { ClipboardCapability, CloudInertiaCapability } from "./capabilities.ts";
import type { OpenIssue, VideoProps, VideoParagraph } from "./generated/contract.ts";
import { placeOf, startOf } from "./clock.ts";
import { ClosedRow, useClosedList } from "./closed-issues.tsx";
import { EmptyList, ListHead } from "./list-head.tsx";
import { ITEM, MessageText } from "./message.tsx";
import { MoreMenu } from "./more-menu.tsx";
import { type Issue, oldParagraph, plural } from "./page-texts.ts";
import { usePromptDialog } from "./prompt-dialog.tsx";
import { issuePrompt } from "./prompts.ts";
import { searchList } from "./search.ts";
import { useListSearch } from "./use-list-search.ts";
import { ONLY_ISSUES, ReasonDialog } from "./reason-dialog.tsx";
import type { BelowVideo } from "./way-back.tsx";

/** The warning of a published video whose open issues lost their paragraphs. */
export function LostIssues({ count }: { readonly count: number }) {
  if (count === 0) return null;
  return <Badge variant="warning">{plural(count, "issue lost its sentence", "issues lost their sentences")}</Badge>;
}

/** The id of `issue`, in code mode. */
const idIn = (codeMode: boolean, { id }: Issue): string | null | undefined => (codeMode ? id : null);

/** The dialog that closes an issue on a published video, and the function that opens it. */
export function useClosing(
  capabilities: Capabilities<CloudInertiaCapability>,
  { org, address }: Pick<VideoProps, "org" | "address">,
) {
  const { url } = usePage();
  const action = useAction(capabilities, "/{org}/actions/issue/close", { org });
  const [open, setOpen] = useState(false);
  /** The issue of the dialog. It stays while the dialog closes. */
  const [closing, setClosing] = useState<Issue | null | undefined>(null);
  return {
    close: (issue: Issue): void => {
      setClosing(issue);
      setOpen(true);
    },
    dialog: (
      <ReasonDialog
        title="Close this issue"
        label="Why do you close it?"
        action="Close issue"
        pending={action.pending}
        open={open}
        onOpenChange={setOpen}
        onSend={(text, sent) => {
          if (closing == null) return;
          void action.submit(
            { address, issue: closing.id, text, back: url },
            {
              ...ONLY_ISSUES,
              only: [...ONLY_ISSUES.only, "closed", "project"],
              ...sent,
            },
          );
        }}
      >
        {closing != null && (
          <div className="max-h-32 overflow-y-auto">
            <MessageText text={closing.text} said={closing} />
          </div>
        )}
      </ReasonDialog>
    ),
  };
}

/** The issues of a video that have their paragraph in it, by chapter and then by paragraph, in the order of the
 * video. */
function byChapter(paragraphs: readonly VideoParagraph[], issues: readonly OpenIssue[]) {
  const said = paragraphs.flatMap((at) => {
    const own = issues.filter(({ place }) => place?.chapter === at.chapter && place.number === at.number);
    return own.length === 0 ? [] : [{ at, issues: own }];
  });
  return [...Map.groupBy(said, ({ at }) => at.chapterNumber).values()];
}

/** What the search of a list of issues looks in. */
export const textsOfIssue = ({ text, paragraph, person }: Pick<Issue, "text" | "paragraph" | "person">) => [
  text,
  paragraph,
  person,
];

/** The issues of a published video, below it: the open ones in a list for each chapter, or the closed ones. The open ones
 * that lost their paragraph are first. A click on the time of a paragraph moves the video to it. */
export function VideoIssues({
  capabilities,
  codeMode,
  org,
  address,
  archived,
  issues,
  closed,
  video,
}: Pick<VideoProps, "org" | "address" | "issues" | "closed"> & {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability>;
  readonly codeMode: boolean;
  /** The project is archived: nobody writes or closes an issue. */
  readonly archived: boolean;
  readonly video: BelowVideo;
}) {
  const {
    paragraphs,
    narrator,
    way: { go, forget, button: wayBack },
  } = video;
  const list = useClosedList(capabilities, org, video.link, closed);
  const { close, dialog } = useClosing(capabilities, { org, address });
  const search = useListSearch("Search issues");
  const open = searchList(issues, textsOfIssue, search.text);
  const closedOnes = list.items == null ? null : searchList(list.items, textsOfIssue, search.text);
  const shown = closedOnes == null ? open : [];
  const prompt = usePromptDialog(capabilities);
  const lost = shown.filter(({ place }) => place == null);
  const row = (issue: OpenIssue) => (
    <MessageText
      text={issue.text}
      said={issue}
      id={idIn(codeMode, issue)}
      below={issue.place == null ? oldParagraph(issue) : null}
      menu={
        archived ? null : (
          <MoreMenu name={`the issue of ${issue.person}`}>
            <DropdownMenu.Item
              onClick={() =>
                prompt.ask(issuePrompt({ org, address }, issue, issue.place == null ? "gone" : "in the video"))
              }
            >
              Ask agent
            </DropdownMenu.Item>
            <DropdownMenu.Item
              onClick={() => {
                forget();
                close(issue);
              }}
            >
              Close
            </DropdownMenu.Item>
          </MoreMenu>
        )
      }
    />
  );
  return (
    <section aria-label="Issues">
      <div className="flex max-w-[880px] flex-col gap-6 upto640:gap-4">
        <ListHead
          heading="Issues"
          search={search}
          choice={list.choiceWith(open.length, closedOnes?.length ?? closed.count)}
        >
          {wayBack}
        </ListHead>
        {(closedOnes ?? open).length === 0 && (
          <EmptyList
            search={search}
            what={closedOnes == null ? "open issue" : "closed issue"}
            title={closedOnes == null ? "No open issue" : "No closed issue"}
            description={
              archived || closedOnes != null
                ? null
                : "To write one, press the speech balloon in the controls of the video."
            }
          />
        )}
        {lost.length > 0 && (
          <div className="flex flex-col gap-2">
            <Text variant="secondary" size="sm" bold as="h3">
              <span className="text-kumo-warning">
                {lost.length === 1 ? "Lost its sentence" : "Lost their sentences"}
              </span>
            </Text>
            <LayerCard render={<ul />}>
              {lost.map((issue) => (
                <li key={issue.id} className={`py-3 pr-4 pl-15 upto640:pl-4 ${ITEM}`}>
                  {row(issue)}
                </li>
              ))}
            </LayerCard>
          </div>
        )}
        {byChapter(paragraphs, shown).map((said) => {
          const chapter = said[0]?.at;
          return (
            <div key={chapter?.chapter} className="flex flex-col gap-2 wrap-anywhere">
              <Text variant="secondary" size="sm" bold as="h3">
                {`Chapter ${String(chapter?.chapterNumber)} · ${String(chapter?.title)}`}
              </Text>
              <LayerCard render={<ul />}>
                {said.map(({ at, issues: own }) => (
                  <li key={at.number} className={`flex py-3 pr-4 ${ITEM}`}>
                    <button
                      type="button"
                      aria-label={`Go to ${placeOf(at, narrator)}`}
                      className="-my-3 flex w-15 flex-none cursor-pointer items-start border-0 bg-transparent py-3 pl-4 text-left text-accent tabular-nums hover:underline focus-visible:-outline-offset-4"
                      onClick={(event) => go(event, at)}
                    >
                      {startOf(at, narrator) ?? <PlayIcon aria-hidden="true" size={16} className="my-0.5" />}
                    </button>
                    <ul className="m-0 flex min-w-0 flex-1 list-none flex-col gap-4 p-0">
                      {own.map((issue) => (
                        <li key={issue.id}>{row(issue)}</li>
                      ))}
                    </ul>
                  </li>
                ))}
              </LayerCard>
            </div>
          );
        })}
        {closedOnes != null && closedOnes.length > 0 && (
          <LayerCard render={<ul />}>
            {closedOnes.map((issue) => (
              <li key={issue.id} className={`px-4 py-3 ${ITEM}`}>
                <ClosedRow
                  capabilities={capabilities}
                  codeMode={codeMode}
                  org={org}
                  address={address}
                  issue={issue}
                  video={video}
                />
              </li>
            ))}
          </LayerCard>
        )}
        {list.controls}
      </div>
      {prompt.dialog}
      {dialog}
    </section>
  );
}
