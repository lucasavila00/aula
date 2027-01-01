// The comments on a draft, with their answers. The page of the draft has all of them in a tab, and the page of a video of the
// draft has those on the video below it, in the order of the video. What a person writes on a published video is an issue:
// issues.tsx.
import type { Capabilities } from "@beff/diy";
import { Button } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { useRef, useState } from "react";

import type {
  CalendarCapability,
  ClipboardCapability,
  CloudInertiaCapability,
  TextsCapability,
} from "./capabilities.ts";
import { ISSUE_VIEWS } from "./closed-issues.tsx";
import { type Feedback, FeedbackItem } from "./feedback-item.tsx";
import { FeedbackByChapter, FeedbackList } from "./feedback-list.tsx";
import type { FeedbackSentence } from "./feedback-place.tsx";
import { EmptyList, ListHead } from "./list-head.tsx";
import type { BranchProps, Comment, CommentAnswer, CommentChange, CommentPlace, Right } from "./generated/contract.ts";
import { NewCommentDialog } from "./new-comment-dialog.tsx";
import { plural } from "./page-texts.ts";
import { usePromptDialog } from "./prompt-dialog.tsx";
import { commentPrompt } from "./prompts.ts";
import { ONLY_COMMENTS, ReasonDialog } from "./reason-dialog.tsx";
import { matches } from "./search.ts";
import { usePageList } from "./use-list-search.ts";
import { PageLink } from "./page-link.tsx";
import { type BelowVideo, goToOf } from "./way-back.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** The names of the list in the query (ADR 48). */
const COMMENTS = { q: "commentsQ", view: "commentsView" } as const;

/** What a person writes about a comment. */
type Writing = "answer" | CommentChange;

const DIALOGS = {
  answer: { kind: "answer", title: "Answer this comment", label: "Answer", action: "Answer" },
  close: {
    kind: "closeComment",
    title: "Close this comment",
    label: "Why do you close it?",
    action: "Close comment",
  },
  open: {
    kind: "openComment",
    title: "Open this comment again",
    label: "Why do you open it again?",
    action: "Open again",
  },
} as const satisfies Record<Writing, object>;

/** The dialog that answers a comment, closes it or opens it again, and the function that opens it. */
function useWriting(
  capabilities: Capabilities<CloudInertiaCapability | TextsCapability | CalendarCapability>,
  strings: CloudStrings,
  { org, address, branch }: Pick<BranchProps, "org" | "address" | "branch">,
  /** What gets the focus when the "…" button of the comment is not on the page any more. */
  instead: () => HTMLElement | null | undefined,
) {
  const { url } = usePage();
  const answer = useAction(capabilities, "/{org}/actions/comment/answer", { org });
  const change = useAction(capabilities, "/{org}/actions/comment/change", { org });
  const [open, setOpen] = useState(false);
  /** What the dialog is about. It stays while the dialog closes. */
  const [about, setAbout] = useState<{ readonly writing: Writing; readonly comment: Comment } | null | undefined>(null);
  const button = useRef<HTMLButtonElement | null | undefined>(null);
  const { kind, ...words } = DIALOGS[about?.writing ?? "answer"];
  const last = about?.comment.answers.at(-1) ?? about?.comment;
  return {
    ask: (next: Writing, comment: Comment, more: HTMLButtonElement | null | undefined): void => {
      button.current = more;
      setAbout({ writing: next, comment });
      setOpen(true);
    },
    dialog: about != null && (
      <ReasonDialog
        {...words}
        capabilities={capabilities}
        strings={strings}
        textKey={{ kind, org, address, branch, comment: about.comment.id }}
        pending={answer.pending || change.pending}
        open={open}
        onOpenChange={setOpen}
        finalFocus={() => (button.current?.isConnected === true ? button.current : instead())}
        onSend={(text, sent) => {
          const { writing } = about;
          const body = { address, branch, comment: about.comment.id, text, back: url };
          const options = { ...ONLY_COMMENTS, ...sent };
          void (writing === "answer"
            ? answer.submit(body, options)
            : change.submit({ ...body, does: writing }, options));
        }}
      >
        {last != null && (
          <div className="max-h-48 overflow-y-auto">
            <FeedbackItem
              capabilities={capabilities}
              strings={strings}
              codeMode={false}
              item={{ ...textOf(last), id: about.comment.id, org, address }}
            />
          </div>
        )}
      </ReasonDialog>
    ),
  };
}

/** The words of a comment or of an answer, and who wrote them. */
const textOf = ({
  text,
  person,
  platform,
  time,
}: Comment | CommentAnswer): Pick<Feedback, keyof Comment & keyof CommentAnswer> => ({
  text,
  person,
  platform,
  time,
});

/** What the video says at the place of a comment of the revision `watched`. */
function sentenceOf({ paragraph, says }: CommentPlace, watched: number): FeedbackSentence {
  if (says?.kind === "changed") {
    return {
      kind: "changed",
      before: { name: `Revision ${String(watched)}`, spans: says.before },
      after: { name: `Revision ${String(says.revision)}`, spans: says.after },
    };
  }
  return says?.kind === "gone"
    ? { kind: "gone", text: paragraph, by: `Revision ${String(says.revision)}` }
    : { kind: "says", text: paragraph };
}

/** The sentence in the revision that the page shows. Null: the revision does not have it. */
const inRevision = ({ place }: Comment) => (place?.says == null || place.says.kind === "gone" ? null : place.says);

/** The video and the sentence of a comment. Its link plays the revision of `says` at the sentence. */
function placeOf(comment: Comment): Feedback["place"] {
  const { place, revision } = comment;
  if (place == null) return "whole draft";
  const at = inRevision(comment);
  return {
    video: { title: place.title, seconds: at?.seconds, href: at?.link },
    sentence: sentenceOf(place, revision),
  };
}

/** The place of a comment in the list below its video. An open one is below the time of its sentence, so the row has the
 * sentence only when the revision of the page does not say it. */
function placeBelow(strings: CloudStrings, comment: Comment, byChapter: boolean, video: BelowVideo): Feedback["place"] {
  const { place, revision } = comment;
  if (place == null || (byChapter && place.says?.kind === "same")) return null;
  return {
    sentence: sentenceOf(place, revision),
    goTo: byChapter ? null : goToOf(strings, inRevision(comment), video),
  };
}

/** The link to the comments that are not on the video of the page. */
function OtherComments({
  capabilities,
  count,
  draft: { org, address, branch },
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  /** The number of the open ones. */
  readonly count: number;
  readonly draft: Pick<BranchProps, "org" | "address" | "branch">;
}) {
  if (count === 0) return null;
  return (
    <p className="m-0">
      <PageLink
        capabilities={capabilities}
        to="/{org}/projects/{address}/drafts/{...branch}"
        params={{ org, address, branch }}
        search={{ tab: "comments" }}
      >
        {plural(count, "open comment on another part of the draft", "open comments on other parts of the draft")}
      </PageLink>
    </p>
  );
}

/** The comments on a draft: the open ones, which stop its publish, or the closed ones. Each comment on a published draft is
 * closed, so there is no choice. */
export function DraftComments({
  capabilities,
  strings,
  codeMode,
  rights,
  draft: { org, address, branch, commentCommit, state, comments, archived },
  below,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<
    CloudInertiaCapability | ClipboardCapability | TextsCapability | CalendarCapability
  >;
  readonly codeMode: boolean;
  readonly rights: readonly Right[];
  readonly draft: Pick<BranchProps, "org" | "address" | "branch" | "commentCommit" | "state" | "comments"> & {
    /** The project is archived: nobody writes a new comment or an answer. */
    readonly archived: boolean;
  };
  /** On the page of a video of the draft: `comments` has only those on the video, and the speech balloon of the video writes
   * one. */
  readonly below?:
    | {
        readonly video: BelowVideo;
        /** The number of the open comments on the other videos and on the whole draft. */
        readonly otherOpen: number;
      }
    | null
    | undefined;
}) {
  const [starting, setStarting] = useState(false);
  /** The commit of the page when the dialog opened: a new revision can come while the person writes. */
  const [watched, setWatched] = useState(commentCommit);
  const {
    search,
    value: view,
    onChange,
  } = usePageList(capabilities, { name: "Search comments", views: ISSUE_VIEWS, names: COMMENTS });
  const start = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLElement>(null);
  const { ask, dialog } = useWriting(
    capabilities,
    strings,
    { org, address, branch },
    // The comment went to the other option.
    () => list.current?.querySelector<HTMLElement>("[aria-selected=true]"),
  );
  const prompt = usePromptDialog(capabilities, strings);
  const { words } = search;
  const placeIn = (comment: Comment): Feedback["place"] =>
    below == null ? placeOf(comment) : placeBelow(strings, comment, comment.open, below.video);
  const found = comments
    .filter((comment) => {
      const said = [comment, ...comment.answers].flatMap(({ text, person }) => [text, person]);
      // The search finds only what the row shows.
      const place = placeIn(comment);
      const at = place === "whole draft" ? null : place;
      return matches(words, [
        ...said,
        ...(at?.video == null ? [] : [at.video.title]),
        ...(at?.sentence == null || comment.place == null ? [] : [comment.place.paragraph]),
      ]);
    })
    .toReversed();
  const [open, closed] = [found.filter((comment) => comment.open), found.filter((comment) => !comment.open)];
  const published = state === "published";
  const shown = published ? found : view === "open" ? open : closed;
  const menuOf = (comment: Comment): Feedback["menu"] => {
    const item = (name: string, writing: Writing) => ({
      name,
      onClick: (more: HTMLButtonElement | null | undefined) => {
        // The row goes to the other option.
        if (writing !== "answer") below?.video.way.forget();
        ask(writing, comment, more);
      },
    });
    const askAgent = {
      name: "Ask agent",
      onClick: () => prompt.ask(commentPrompt(strings, { org, address, branch }, comment)),
    };
    const changes = rights.includes("closeComment");
    const items = comment.open
      ? [
          ...(archived ? [] : [item("Answer", "answer")]),
          ...(rights.includes("push") ? [askAgent] : []),
          ...(changes ? [item("Close", "close")] : []),
        ]
      : changes
        ? [item("Open again", "open")]
        : [];
    return items.length === 0 ? null : { name: `the comment of ${comment.person}`, items };
  };
  const itemOf = (comment: Comment): Feedback => ({
    ...textOf(comment),
    id: comment.id,
    org,
    address,
    revision: comment.revision,
    place: placeIn(comment),
    answers: comment.answers.map((answer) => ({ ...answer, kind: "text" })),
    menu: state === "open" ? menuOf(comment) : null,
  });
  const takesComment = state === "open" && !archived;
  const how = below == null ? "press New comment" : "press the speech balloon in the controls of the video";
  const heading = below == null ? null : "Comments on the draft";
  const what = published ? "comment" : `${view} comment`;
  return (
    <section ref={list} aria-label={heading ?? "Comments"} className="flex max-w-[880px] flex-col gap-6 upto640:gap-4">
      <ListHead
        strings={strings}
        heading={heading}
        search={search}
        choice={
          published
            ? null
            : {
                name: "Which comments",
                value: view,
                options: [
                  { id: "open", word: "Open", count: open.length },
                  { id: "closed", word: "Closed", count: closed.length },
                ],
                onChange,
              }
        }
      >
        {below?.video.way.button}
        {takesComment && below == null && (
          <Button
            ref={start}
            variant="secondary"
            onClick={() => {
              setWatched(commentCommit);
              setStarting(true);
            }}
          >
            New comment
          </Button>
        )}
      </ListHead>
      {below != null && (
        <OtherComments capabilities={capabilities} count={below.otherOpen} draft={{ org, address, branch }} />
      )}
      {shown.length === 0 ? (
        <EmptyList
          strings={strings}
          search={search}
          title={`No ${what}`}
          description={takesComment && view === "open" ? `To write one, ${how}.` : null}
        />
      ) : below != null && !published && view === "open" ? (
        <FeedbackByChapter
          capabilities={capabilities}
          strings={strings}
          codeMode={codeMode}
          words={words}
          video={below.video}
          // The oldest first, as the issues of one sentence.
          rows={shown.toReversed().map((comment) => ({ item: itemOf(comment), at: inRevision(comment) }))}
          // All of them are compared with the revision of the page.
          lost={`Not in revision ${String(shown[0]?.place?.says?.revision)}`}
        />
      ) : (
        <FeedbackList
          capabilities={capabilities}
          strings={strings}
          codeMode={codeMode}
          words={words}
          items={shown.map(itemOf)}
        />
      )}
      {prompt.dialog}
      {dialog}
      <NewCommentDialog
        capabilities={capabilities}
        strings={strings}
        draft={{ org, address, branch, commit: watched }}
        open={starting}
        onOpenChange={setStarting}
      />
    </section>
  );
}
