// The comments on the videos: the list below a video, the comments of the deleted videos, and
// what a draft does to the comments.
import type { Capabilities } from "@beff/diy";
import { Badge, Banner, Button, Empty, Text } from "@cloudflare/kumo";
import { SURFACE } from "aula-ui/surface";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { type MouseEvent, type ReactNode, useState } from "react";

import type { ClipboardCapability, CloudInertiaCapability } from "./capabilities.ts";
import { FactsLine } from "./facts-line.tsx";
import type {
  BranchProps,
  Comment,
  CommentPlace,
  VideoComment,
  VideoProps,
  VideoSentence,
} from "./generated/contract.ts";
import { startOf } from "./clock.ts";
import { actorOf, day, plural, shortTime } from "./page-texts.ts";
import { goTo } from "./player-messages.ts";
import { AskAgent } from "./prompt-dialog.tsx";
import { commentPrompt } from "./prompts.ts";
import { ONLY_COMMENTS, ReasonDialog } from "./reason-dialog.tsx";
import { CodeId } from "./videos.tsx";

/** The start of the id of a comment: a person gives it to an agent. */
const shortId = ({ id }: Comment): string => `#${id.slice(0, 8)}`;

/** The id of a comment, the person and the text, then the button of the comment at the end of the line. */
function CommentRow({
  label,
  comment,
  below,
  children,
}: {
  readonly label?: string | null | undefined;
  readonly comment: Comment;
  /** The line under the text. */
  readonly below?: ReactNode | null | undefined;
  readonly children?: ReactNode | null | undefined;
}) {
  return (
    <li className="flex items-start gap-3">
      <div className="min-w-0 flex-1 wrap-anywhere">
        {label != null && `${label} `}
        <CodeId>{shortId(comment)}</CodeId> <span className="font-medium">{actorOf(comment)}</span>:{" "}
        <span className="whitespace-pre-wrap">{comment.text}</span>
        {below != null && <p className="m-0 text-kumo-subtle">{below}</p>}
      </div>
      {children}
    </li>
  );
}

/** The warning of a published video whose open comments lost their sentences. */
export function LostComments({ count }: { readonly count: number }) {
  if (count === 0) return null;
  return <Badge variant="warning">{plural(count, "comment lost its sentence", "comments lost their sentences")}</Badge>;
}

/** The comments that a draft fixes, then the warning of the comments whose sentence it removes. Only the
 * agent changes the list, with the MCP tool `fixes`. */
export function DraftComments({
  capabilities,
  draft: { address, branch, state, fixes, removed },
}: {
  readonly capabilities: Capabilities<ClipboardCapability>;
  readonly draft: Pick<BranchProps, "address" | "branch" | "state" | "fixes" | "removed">;
}) {
  return (
    <>
      <ul aria-label="Comments that this draft fixes" className="flex flex-col gap-2 empty:hidden">
        {fixes.map((comment) => (
          <CommentRow key={comment.id} label="Fixes" comment={comment} />
        ))}
      </ul>
      {removed.length > 0 && (
        <Banner
          variant="alert"
          className="text-[14px] leading-5 text-kumo-default"
          description={
            <div className="flex flex-col gap-3">
              <p className="m-0 font-medium text-kumo-warning">
                {removed.length === 1
                  ? "This draft removes a sentence that has an open comment."
                  : `This draft removes the sentences of ${String(removed.length)} open comments.`}
              </p>
              <ul className="flex flex-col gap-3">
                {removed.map((comment) => (
                  <CommentRow key={comment.id} comment={comment} below={`The sentence was: “${comment.sentence}”`}>
                    {state === "open" && (
                      <AskAgent
                        capabilities={capabilities}
                        variant="secondary"
                        size="sm"
                        prompt={commentPrompt({ address, branch }, comment)}
                      />
                    )}
                  </CommentRow>
                ))}
              </ul>
              <p className="m-0">
                You can publish the draft. A comment that it does not fix then stays open, and its video gets a warning.
              </p>
            </div>
          }
        />
      )}
    </>
  );
}

/** A comment of a list: the person, the day and the id, the sentence, the text, and **Close** at the end of
 * the line. */
function ListedComment({
  comment,
  first,
  mark,
  sentence,
  onClose,
}: {
  readonly comment: Comment;
  /** The first fact of the line of the person. */
  readonly first?: ReactNode | null | undefined;
  readonly mark?: ReactNode | null | undefined;
  readonly sentence: string;
  readonly onClose: () => void;
}) {
  const facts = [
    { id: "first", fact: first },
    { id: "person", fact: <span className="text-kumo-default">{actorOf(comment)}</span> },
    {
      id: "day",
      fact: (
        <time dateTime={comment.time} title={shortTime(comment.time)}>
          {day(comment.time)}
        </time>
      ),
    },
    { id: "id", fact: <CodeId>{shortId(comment)}</CodeId> },
  ];
  return (
    <>
      <div className="flex min-w-0 flex-1 flex-col gap-1 wrap-anywhere">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <FactsLine facts={facts.filter(({ fact }) => fact != null)} />
          {mark}
        </div>
        <p className="m-0 text-kumo-subtle">{sentence}</p>
        <p className="m-0 whitespace-pre-wrap">{comment.text}</p>
      </div>
      <Button variant="ghost" size="sm" className="-mr-2 flex-none" onClick={onClose}>
        Close
      </Button>
    </>
  );
}

const oldSentence = ({ sentence }: Comment): string => `The sentence was: “${sentence}”`;

const LIST = `m-0 flex list-none flex-col rounded-lg p-0 ${SURFACE}`;
const ITEM = "flex items-start gap-3 border-b border-kumo-hairline px-4 py-3 last:border-b-0";

/** The dialog that closes a comment of a list, and the function that opens it. */
function useClosing(capabilities: Capabilities<CloudInertiaCapability>, address: string) {
  const { url } = usePage();
  const action = useAction(capabilities, "/actions/comment/close");
  const [open, setOpen] = useState(false);
  /** The comment of the dialog. It stays while the dialog closes. */
  const [closing, setClosing] = useState<Comment | null | undefined>(null);
  return {
    close: (comment: Comment): void => {
      setClosing(comment);
      setOpen(true);
    },
    dialog: (
      <ReasonDialog
        title="Close this comment"
        label="Why do you close it?"
        action="Close comment"
        pending={action.pending}
        open={open}
        onOpenChange={setOpen}
        onSend={(text, sent) => {
          if (closing == null) return;
          void action.submit({ address, comment: closing.id, text, back: url }, { ...ONLY_COMMENTS, ...sent });
        }}
      >
        {closing != null && (
          <div className="wrap-anywhere">
            <span className="font-medium">{actorOf(closing)}</span>:{" "}
            <span className="whitespace-pre-wrap">{closing.text}</span>
            <p className="m-0 text-kumo-subtle">“{closing.sentence}”</p>
          </div>
        )}
      </ReasonDialog>
    ),
  };
}

/** The mark of a comment on the page of a video. */
function Mark({ comment: { fixed, place } }: { readonly comment: VideoComment }) {
  if (fixed) return <Badge variant="success">This draft fixes it</Badge>;
  return place == null ? <Badge variant="warning">Lost its sentence</Badge> : null;
}

/** Moves the video to the sentence `at`, and the page to its top. */
const go = ({ currentTarget }: MouseEvent, at: VideoSentence): void => {
  const document = currentTarget.ownerDocument;
  goTo(document, { chapter: at.chapterNumber, number: at.number });
  document.defaultView?.scrollTo({ top: 0 });
};

/** The open comments of a video, below it. Those that lost their sentence are first. A click on a time moves
 * the video to the sentence, and the page to its top. */
export function VideoComments({
  capabilities,
  address,
  sentences,
  comments,
  narrator,
}: Pick<VideoProps, "address" | "sentences" | "comments"> & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  /** The voice of the times. Null: the page does not know them, and shows the chapter. */
  readonly narrator: string | null | undefined;
}) {
  const { close, dialog } = useClosing(capabilities, address);
  const sentenceAt = ({ chapter, number }: CommentPlace): VideoSentence | null | undefined =>
    sentences.find((one) => one.chapter === chapter && one.number === number);
  return (
    <section aria-label="Comments" className="px-4 pt-3 pb-16 medium:px-aula-6 wide:px-aula-3">
      <div className="flex max-w-[880px] flex-col gap-4">
        <Text variant="heading" as="h2">
          Comments ({String(comments.length)})
        </Text>
        {comments.length === 0 ? (
          <Empty
            title="No open comment"
            description="To write one, press the speech balloon in the controls of the video."
          />
        ) : (
          <ul className={LIST}>
            {comments.map((comment) => {
              const { place } = comment;
              const at = place == null ? null : sentenceAt(place);
              const time = at == null ? null : (startOf(at, narrator) ?? `Ch. ${String(at.chapterNumber)}`);
              return (
                <li key={comment.id} className={ITEM}>
                  <span className="w-11 flex-none">
                    {at != null && (
                      <button
                        type="button"
                        aria-label={`Go to ${String(time)}`}
                        className="cursor-pointer border-0 bg-transparent p-0 text-accent tabular-nums hover:underline"
                        onClick={(event) => go(event, at)}
                      >
                        {time}
                      </button>
                    )}
                  </span>
                  <ListedComment
                    comment={comment}
                    mark={<Mark comment={comment} />}
                    sentence={place == null ? oldSentence(comment) : `“${comment.sentence}”`}
                    onClose={() => close(comment)}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {dialog}
    </section>
  );
}

/** The open comments of the videos that the project does not have any more, on the page of the project. */
export function DeletedVideoComments({
  capabilities,
  address,
  comments,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly address: string;
  readonly comments: readonly Comment[];
}) {
  const { close, dialog } = useClosing(capabilities, address);
  return (
    <>
      {comments.length > 0 && (
        <section aria-label="Comments on deleted videos" className="flex flex-col gap-4">
          <Text variant="heading" as="h2">
            Comments on deleted videos ({String(comments.length)})
          </Text>
          <ul className={LIST}>
            {comments.map((comment) => (
              <li key={comment.id} className={ITEM}>
                <ListedComment
                  comment={comment}
                  first={<CodeId>{comment.video}</CodeId>}
                  sentence={oldSentence(comment)}
                  onClose={() => close(comment)}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
      {dialog}
    </>
  );
}
