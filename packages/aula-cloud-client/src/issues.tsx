// The issues of a published video, in the list below it. The closed ones are in closed-issues.tsx, the list of a project
// is in project-issues.tsx, and the issues that a draft closes are in draft-issues.tsx.
import type { Capabilities } from "@beff/diy";
import { Badge, DropdownMenu, LayerCard, Text } from "@cloudflare/kumo";
import { PlayIcon } from "@phosphor-icons/react";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { useState } from "react";

import type { ClipboardCapability, CloudInertiaCapability, TextsCapability } from "./capabilities.ts";
import type { OpenIssue, VideoProps, VideoParagraph } from "./generated/contract.ts";
import { placeOf, startOf } from "./clock.ts";
import { ClosedList, useVideoIssues } from "./closed-issues.tsx";
import { EmptyList, ListHead } from "./list-head.tsx";
import { Marked } from "./marked.tsx";
import { ITEM, MessageText } from "./message.tsx";
import { MoreMenu } from "./more-menu.tsx";
import { type Issue, oldParagraph, plural } from "./page-texts.ts";
import { usePromptDialog } from "./prompt-dialog.tsx";
import { issuePrompt } from "./prompts.ts";
import { ONLY_ISSUES, ReasonDialog } from "./reason-dialog.tsx";
import { matches } from "./search.ts";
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
  capabilities: Capabilities<CloudInertiaCapability | TextsCapability>,
  { org }: Pick<VideoProps, "org">,
) {
  const { url } = usePage();
  const action = useAction(capabilities, "/{org}/actions/issue/close", { org });
  const [open, setOpen] = useState(false);
  /** The issue of the dialog. It stays while the dialog closes. */
  const [closing, setClosing] = useState<{ readonly address: string; readonly issue: Issue } | null | undefined>(null);
  return {
    /** Closes an issue of the project `address`. */
    close: (address: string, issue: Issue): void => {
      setClosing({ address, issue });
      setOpen(true);
    },
    dialog: closing != null && (
      <ReasonDialog
        capabilities={capabilities}
        textKey={{ kind: "closeIssue", org, address: closing.address, issue: closing.issue.id }}
        title="Close this issue"
        label="Why do you close it?"
        action="Close issue"
        pending={action.pending}
        open={open}
        onOpenChange={setOpen}
        onSend={(text, sent) => {
          void action.submit(
            { address: closing.address, issue: closing.issue.id, text, back: url },
            {
              ...ONLY_ISSUES,
              only: [...ONLY_ISSUES.only, "open", "closed", "project", "openItems"],
              ...sent,
            },
          );
        }}
      >
        <div className="max-h-32 overflow-y-auto">
          <MessageText text={closing.issue.text} said={closing.issue} />
        </div>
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

/** The issues of a published video, below it: the open ones in a list for each chapter, or the closed ones. The open ones that
 * lost their paragraph are first. A click on the time of a paragraph moves the video to it. */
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
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability | TextsCapability>;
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
  const list = useVideoIssues(capabilities, closed);
  const { words } = list.search;
  const { close, dialog } = useClosing(capabilities, { org });
  const prompt = usePromptDialog(capabilities);
  // A row has its paragraph only when the video does not say it any more.
  const open = issues.filter(({ text, person, paragraph, place }) =>
    matches(words, place == null ? [text, person, paragraph] : [text, person]),
  );
  const shown = list.closed == null ? open : [];
  const lost = shown.filter(({ place }) => place == null);
  const row = (issue: OpenIssue) => (
    <MessageText
      text={issue.text}
      said={issue}
      words={words}
      id={idIn(codeMode, issue)}
      below={issue.place == null ? <Marked text={oldParagraph(issue)} words={words} /> : null}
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
                close(address, issue);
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
        <ListHead heading="Issues" search={list.search} choice={list.choiceWith(open.length)}>
          {wayBack}
        </ListHead>
        {list.closed == null && open.length === 0 && (
          <EmptyList
            search={list.search}
            what="open issue"
            title="No open issue"
            description={archived ? null : "To write one, press the speech balloon in the controls of the video."}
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
        {list.closed != null && (
          <ClosedList
            capabilities={capabilities}
            codeMode={codeMode}
            org={org}
            address={address}
            list={{ search: list.search, closed: list.closed }}
            video={video}
          />
        )}
        {list.controls}
      </div>
      {prompt.dialog}
      {dialog}
    </section>
  );
}
