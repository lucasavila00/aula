// The issues of a published video, in the list below it, and the issues that a draft closes: in a tab of its page and below
// its video. The closed ones are in closed-issues.tsx, and the list of a project is in project-issues.tsx.
import type { Capabilities } from "@beff/diy";
import { counted } from "aula-ui/numbers";
import { fill, plural } from "aula-ui/ui-catalog";
import { Badge, Empty } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { useState } from "react";

import type {
  CalendarCapability,
  ClipboardCapability,
  CloudInertiaCapability,
  TextsCapability,
} from "./capabilities.ts";
import { ClosedList, useVideoIssues } from "./closed-issues.tsx";
import { type Feedback, FeedbackItem } from "./feedback-item.tsx";
import { FeedbackByChapter, FeedbackInOrder, FeedbackList } from "./feedback-list.tsx";
import type { FeedbackSentence } from "./feedback-place.tsx";
import type { BranchProps, DraftIssue, OpenIssue, VideoProps, Right } from "./generated/contract.ts";
import { EmptyList, ListHead } from "./list-head.tsx";
import { PageButton } from "./page-button.tsx";
import type { Issue } from "./page-texts.ts";
import { usePromptDialog } from "./prompt-dialog.tsx";
import { issuePrompt } from "./prompts.ts";
import { ONLY_ISSUES, ReasonDialog } from "./reason-dialog.tsx";
import { matches } from "./search.ts";
import type { BelowVideo } from "./way-back.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** The warning of a published video whose open issues lost their paragraphs. */
export function LostIssues({ strings, count }: { readonly strings: CloudStrings; readonly count: number }) {
  if (count === 0) return null;
  return <Badge variant="warning">{counted(strings.project.lostIssues, count, strings)}</Badge>;
}

/** What each row has of an issue. */
export const feedbackOf = (
  { org, address }: Pick<Feedback, "org" | "address">,
  { id, text, person, platform, time }: Issue,
): Feedback => ({ id, org, address, text, person, platform, time });

/** The dialog that closes an issue on a published video, and the function that opens it. */
export function useClosing(
  capabilities: Capabilities<CloudInertiaCapability | TextsCapability | CalendarCapability>,
  strings: CloudStrings,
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
        strings={strings}
        textKey={{ kind: "closeIssue", org, address: closing.address, issue: closing.issue.id }}
        {...strings.issues.close}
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
        <div className="max-h-48 overflow-y-auto">
          <FeedbackItem
            capabilities={capabilities}
            strings={strings}
            codeMode={false}
            item={feedbackOf({ org, address: closing.address }, closing.issue)}
          />
        </div>
      </ReasonDialog>
    ),
  };
}

/** The issues of a published video, below it: the open ones in a list for each chapter, or the closed ones. The open ones that
 * lost their paragraph are first. A click on the time of a paragraph moves the video to it. */
export function VideoIssues({
  capabilities,
  strings,
  codeMode,
  org,
  address,
  archived,
  rights,
  issues,
  closed,
  video,
}: Pick<VideoProps, "org" | "address" | "issues" | "closed"> & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<
    CloudInertiaCapability | ClipboardCapability | TextsCapability | CalendarCapability
  >;
  readonly codeMode: boolean;
  /** The project is archived: nobody writes an issue. */
  readonly archived: boolean;
  readonly rights: readonly Right[];
  readonly video: BelowVideo;
}) {
  const list = useVideoIssues(capabilities, strings, closed);
  const { words } = list.search;
  const { close, dialog } = useClosing(capabilities, strings, { org });
  const prompt = usePromptDialog(capabilities, strings);
  // A row has its paragraph only when the video does not say it any more.
  const open = issues.filter(({ text, person, paragraph, place }) =>
    matches(words, place == null ? [text, person, paragraph] : [text, person]),
  );
  const itemOf = (issue: OpenIssue): Feedback => ({
    ...feedbackOf({ org, address }, issue),
    place: issue.place == null ? { sentence: { kind: "said", text: issue.paragraph } } : null,
    menu: !rights.includes("closeIssue")
      ? null
      : {
          label: fill(strings.issues.more, { person: issue.person }),
          items: [
            {
              name: strings.prompts.askAgent,
              onClick: () =>
                prompt.ask(issuePrompt(strings, { org, address }, issue, issue.place == null ? "gone" : "inVideo")),
            },
            {
              name: strings.feedback.close,
              onClick: () => {
                video.way.forget();
                close(address, issue);
              },
            },
          ],
        },
  });
  return (
    <section aria-label={strings.issues.issues}>
      <div className="flex max-w-[880px] flex-col gap-6 upto640:gap-4">
        <ListHead
          strings={strings}
          heading={strings.issues.issues}
          search={list.search}
          choice={list.choiceWith(open.length)}
        >
          {video.way.button}
        </ListHead>
        {list.closed != null ? (
          <ClosedList
            capabilities={capabilities}
            strings={strings}
            codeMode={codeMode}
            org={org}
            address={address}
            search={list.search}
            closed={list.closed}
            video={video}
          />
        ) : open.length === 0 ? (
          <EmptyList
            strings={strings}
            search={list.search}
            title={strings.issues.none.open}
            description={archived ? null : strings.issues.writeBelow}
          />
        ) : (
          <FeedbackByChapter
            capabilities={capabilities}
            strings={strings}
            codeMode={codeMode}
            words={words}
            video={video}
            rows={open.map((issue) => ({ item: itemOf(issue), at: issue.place }))}
            lost={plural(strings.issues.lost, open.filter(({ place }) => place == null).length, strings.language)}
          />
        )}
        {list.controls}
      </div>
      {prompt.dialog}
      {dialog}
    </section>
  );
}

/** What the publish of a draft does to the issues, in one line below the title of the draft. It goes to the tab **Issues**. */
export function DraftIssuesLine({
  capabilities,
  strings,
  count,
  href,
  onShow,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  /** The number of the issues that the publish closes. */
  readonly count: number;
  /** The URL of the tab. */
  readonly href: string;
  /** Runs after a click that shows the tab. */
  readonly onShow: () => void;
}) {
  if (count === 0) return null;
  return (
    <PageButton
      capabilities={capabilities}
      onPush={onShow}
      variant="secondary"
      size="sm"
      className="mt-1 h-auto min-h-6.5 w-auto self-start text-left pointer-coarse:min-h-10"
      href={href}
    >
      {counted(strings.draft.closesIssues, count, strings)}
    </PageButton>
  );
}

/** What the draft says at the sentence of an issue. */
function draftSentence({ feedback }: CloudStrings, { paragraph, says }: DraftIssue): FeedbackSentence {
  if (says?.kind === "changed") {
    return {
      kind: "changed",
      before: { name: feedback.published, spans: says.before },
      after: { name: feedback.draft, spans: says.after },
    };
  }
  return says?.kind === "gone"
    ? { kind: "gone", text: paragraph, by: feedback.draft }
    : { kind: "says", text: paragraph };
}

/** The place of the sentence in the draft. Null: the draft does not have it, or it is not known. */
const inDraft = ({ says }: DraftIssue) => (says == null || says.kind === "gone" ? null : says);

/** The tab **Issues** of a draft: the issues that its publish closes. A row plays the draft at the sentence. */
export function DraftIssues({
  capabilities,
  strings,
  codeMode,
  draft: { org, address, state, issues },
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly codeMode: boolean;
  readonly draft: Pick<BranchProps, "org" | "address" | "state" | "issues">;
}) {
  return (
    <section aria-label={strings.issues.issues} className="max-w-[880px]">
      {issues.length === 0 ? (
        <Empty title={state === "published" ? strings.issues.noneOfPublished : strings.issues.noneOfDraft} />
      ) : (
        <FeedbackList
          capabilities={capabilities}
          strings={strings}
          codeMode={codeMode}
          items={issues.map((issue) => {
            const at = inDraft(issue);
            return {
              ...feedbackOf({ org, address }, issue),
              place: {
                video: { title: issue.title, seconds: at?.seconds, href: at?.link },
                sentence: draftSentence(strings, issue),
              },
            };
          })}
        />
      )}
    </section>
  );
}

/** The issues that the publish of a draft closes, below one of its videos. */
export function DraftVideoIssues({
  capabilities,
  strings,
  codeMode,
  org,
  address,
  issues,
  video,
}: Pick<VideoProps, "org" | "address"> & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly codeMode: boolean;
  readonly issues: VideoProps["draftIssues"];
  readonly video: BelowVideo;
}) {
  if (issues.length === 0) return null;
  const heading = strings.issues.draftCloses;
  return (
    <section aria-label={heading} className="flex max-w-[880px] flex-col gap-6 upto640:gap-4">
      <ListHead strings={strings} heading={heading} />
      <FeedbackInOrder
        capabilities={capabilities}
        strings={strings}
        codeMode={codeMode}
        video={video}
        rows={issues.map((issue) => ({
          item: {
            ...feedbackOf({ org, address }, issue),
            // The video at the time of the row says the sentence that did not change.
            place: issue.says?.kind === "same" ? null : { sentence: draftSentence(strings, issue) },
          },
          at: inDraft(issue),
        }))}
      />
    </section>
  );
}
