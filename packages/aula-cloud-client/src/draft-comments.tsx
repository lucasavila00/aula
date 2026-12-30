// The comments on a draft, with their answers, in one list. The page of the draft has it in a tab, and the page of a video
// of the draft has it below the video. What a person writes on a published video is an issue:
// issues.tsx.
import type { Capabilities } from "@beff/diy";
import { Button } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { useRef, useState } from "react";

import type { ClipboardCapability, CloudInertiaCapability, TextsCapability } from "./capabilities.ts";
import { ISSUE_VIEWS } from "./closed-issues.tsx";
import { type Feedback, FeedbackItem, type FeedbackSentence } from "./feedback-item.tsx";
import { FeedbackList } from "./feedback-list.tsx";
import { EmptyList, ListHead } from "./list-head.tsx";
import type { BranchProps, Comment, CommentAnswer, CommentChange, CommentPlace } from "./generated/contract.ts";
import { NewCommentDialog } from "./new-comment-dialog.tsx";
import { usePromptDialog } from "./prompt-dialog.tsx";
import { commentPrompt } from "./prompts.ts";
import { ONLY_COMMENTS, ReasonDialog } from "./reason-dialog.tsx";
import { matches } from "./search.ts";
import { usePageList } from "./use-list-search.ts";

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
  capabilities: Capabilities<CloudInertiaCapability | TextsCapability>,
  { org, address, branch }: Pick<BranchProps, "org" | "address" | "branch">,
  /** What gets the focus when the "…" button of the comment is not on the page any more. */
  instead: () => HTMLElement | null | undefined,
) {
  const { url } = usePage();
  const write = useAction(capabilities, "/{org}/actions/comment/answer", { org });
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
        textKey={{ kind, org, address, branch, comment: about.comment.id }}
        pending={write.pending}
        open={open}
        onOpenChange={setOpen}
        finalFocus={() => (button.current?.isConnected === true ? button.current : instead())}
        onSend={(text, sent) => {
          const does = about.writing === "answer" ? null : about.writing;
          const answer = { address, branch, comment: about.comment.id, text, does, back: url };
          void write.submit(answer, { ...ONLY_COMMENTS, ...sent });
        }}
      >
        {last != null && (
          <div className="max-h-32 overflow-y-auto">
            <FeedbackItem
              capabilities={capabilities}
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

/** What the answer did to its comment. An agent closes a comment with a revision. */
function didOf({ did, revision }: CommentAnswer): string | null | undefined {
  if (did == null) return null;
  if (did === "open") return "opened it again";
  return revision == null ? "closed it" : `closed it in revision ${String(revision)}`;
}

/** What the video says at the place of a comment of the revision `watched`. */
function sentenceOf({ paragraph, says }: CommentPlace, watched: number): FeedbackSentence {
  if (says?.kind === "changed") {
    return {
      kind: "changed",
      before: { name: `Revision ${String(watched)}`, text: paragraph },
      after: { name: `Revision ${String(says.revision)}`, text: says.text },
    };
  }
  return says?.kind === "gone"
    ? { kind: "gone", text: paragraph, by: `Revision ${String(says.revision)}` }
    : { kind: "says", text: paragraph };
}

/** The video and the sentence of a comment. The row plays the revision of `says` at the sentence. */
function placeOf({ place, revision }: Comment): Feedback["place"] {
  if (place == null) return null;
  const at = place.says == null || place.says.kind === "gone" ? null : place.says;
  return {
    video: { title: place.title, seconds: at?.seconds, href: at?.link },
    sentence: sentenceOf(place, revision),
  };
}

/** The comments on a draft: the open ones, which stop its publish, or the closed ones. */
export function DraftComments({
  capabilities,
  codeMode,
  draft: { org, address, branch, commentCommit, comments, takesComment },
  belowVideo,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability | TextsCapability>;
  readonly codeMode: boolean;
  readonly draft: Pick<BranchProps, "org" | "address" | "branch" | "commentCommit" | "comments" | "takesComment">;
  /** On the page of a video of the draft: the speech balloon of the video writes a comment. */
  readonly belowVideo: boolean;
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
    { org, address, branch },
    // The comment went to the other option.
    () => list.current?.querySelector<HTMLElement>("[aria-selected=true]"),
  );
  const prompt = usePromptDialog(capabilities);
  const { words } = search;
  const found = comments
    .filter((comment) => {
      const { place, answers } = comment;
      const said = [comment, ...answers].flatMap(({ text, person }) => [text, person]);
      return matches(words, place == null ? said : [...said, place.title, place.paragraph]);
    })
    .toReversed();
  const [open, closed] = [found.filter((comment) => comment.open), found.filter((comment) => !comment.open)];
  const shown = view === "open" ? open : closed;
  const menuOf = (comment: Comment): Feedback["menu"] => {
    const item = (name: string, writing: Writing) => ({
      name,
      onClick: (more: HTMLButtonElement | null | undefined) => ask(writing, comment, more),
    });
    const askAgent = {
      name: "Ask agent",
      onClick: () => prompt.ask(commentPrompt({ org, address, branch }, comment)),
    };
    return {
      name: `the comment of ${comment.person}`,
      items: comment.open ? [item("Answer", "answer"), askAgent, item("Close", "close")] : [item("Open again", "open")],
    };
  };
  const itemOf = (comment: Comment): Feedback => ({
    ...textOf(comment),
    id: comment.id,
    org,
    address,
    revision: comment.revision,
    place: placeOf(comment),
    answers: comment.answers.map((answer) => ({ ...textOf(answer), kind: "text", did: didOf(answer) })),
    menu: takesComment ? menuOf(comment) : null,
  });
  const how = belowVideo ? "press the speech balloon in the controls of the video" : "press New comment";
  return (
    <section ref={list} aria-label="Comments" className="flex max-w-[880px] flex-col gap-6 upto640:gap-4">
      <ListHead
        heading={belowVideo ? "Comments" : null}
        search={search}
        choice={{
          name: "Which comments",
          value: view,
          options: [
            { id: "open", word: "Open", count: open.length },
            { id: "closed", word: "Closed", count: closed.length },
          ],
          onChange,
        }}
      >
        {takesComment && !belowVideo && (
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
      {shown.length === 0 ? (
        <EmptyList
          search={search}
          what={`${view} comment`}
          title={`No ${view} comment`}
          description={takesComment && view === "open" ? `To write one, ${how}.` : null}
        />
      ) : (
        <FeedbackList capabilities={capabilities} codeMode={codeMode} words={words} items={shown.map(itemOf)} />
      )}
      {prompt.dialog}
      {dialog}
      <NewCommentDialog
        capabilities={capabilities}
        draft={{ org, address, branch, commit: watched }}
        open={starting}
        onOpenChange={setStarting}
      />
    </section>
  );
}
