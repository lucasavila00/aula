// The comments on the videos: the list below a video, the comments of the deleted videos, and
// what a draft does to the comments.
import type { Capabilities } from "@beff/diy";
import { Badge, Button, Empty, Text } from "@cloudflare/kumo";
import { Icon } from "aula-ui/icon";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { type MouseEvent, type ReactNode, useState } from "react";

import type { ClipboardCapability, CloudInertiaCapability } from "./capabilities.ts";
import type {
  BranchProps,
  Comment,
  DraftComment,
  VideoComment,
  VideoProps,
  VideoSentence,
} from "./generated/contract.ts";
import { Watch } from "./changes.tsx";
import { placeOf, startOf } from "./clock.ts";
import { ITEM, LIST, ListHeading, MessageAction, MessageText } from "./message.tsx";
import { plural } from "./page-texts.ts";
import { goTo, playerFrame } from "./player-messages.ts";
import { AskAgent } from "./prompt-dialog.tsx";
import { commentPrompt } from "./prompts.ts";
import { ONLY_COMMENTS, ReasonDialog } from "./reason-dialog.tsx";
import { LINK } from "./videos.tsx";

/** What a draft does to a comment that it fixes. Nobody publishes a draft of an archived project. */
const closesText = (archived: boolean): string => (archived ? "Fixed by this draft" : "Closes when you publish");

/** The warning of a published video whose open comments lost their sentences. */
export function LostComments({ count }: { readonly count: number }) {
  if (count === 0) return null;
  return <Badge variant="warning">{plural(count, "comment lost its sentence", "comments lost their sentences")}</Badge>;
}

/** The sentence that the video does not have any more. */
const oldSentence = ({ sentence }: Comment): string => `The sentence was: “${sentence}”`;

/** The id of `comment`, in code mode. */
const idIn = (codeMode: boolean, { id }: Comment): string | null | undefined => (codeMode ? id : null);

/** What the publish of a draft does to the comments, in one line below its title. It goes to the tab
 * **Comments**. */
export function DraftCommentsLine({
  comments,
  onComments,
}: {
  readonly comments: readonly DraftComment[];
  /** Shows the tab. */
  readonly onComments: () => void;
}) {
  const closes = comments.filter((one) => one.closes).length;
  const lost = comments.length - closes;
  const parts = [
    ...(closes === 0 ? [] : [`Publishing closes ${plural(closes, "comment", "comments")}.`]),
    ...(lost === 0 ? [] : [plural(lost, "comment loses its sentence.", "comments lose their sentences.")]),
  ];
  if (parts.length === 0) return null;
  return (
    <button
      type="button"
      className={`cursor-pointer self-start border-0 bg-transparent p-0 text-left pointer-coarse:min-h-10 ${LINK}`}
      onClick={onComments}
    >
      {parts.join(" ")}
    </button>
  );
}

/** The sentence of a comment before the draft, and what the draft says in its place. */
function DraftSaid({
  capabilities,
  comment: { sentence, says },
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly comment: DraftComment;
}) {
  return (
    <div className="flex flex-col items-start gap-1 border-l-2 border-kumo-hairline pl-3">
      {says?.kind === "changed" ? (
        <dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-1">
          <dt>Before</dt>
          <dd className="m-0">“{sentence}”</dd>
          <dt>After</dt>
          <dd className="m-0 text-kumo-default">“{says.text}”</dd>
        </dl>
      ) : (
        <p className="m-0">“{sentence}”</p>
      )}
      {says?.kind === "gone" && <p className="m-0 text-kumo-default">The draft does not say this any more.</p>}
      {says != null && says.kind !== "gone" && <Watch capabilities={capabilities} link={says.link} />}
    </div>
  );
}

/** The tab **Comments** of a draft: the comments that its publish closes, and those whose sentence it removes. Only the
 * agent changes the list, with the MCP tool `fixes`. */
export function DraftComments({
  capabilities,
  codeMode,
  draft: { address, branch, state, comments },
  archived,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability>;
  readonly codeMode: boolean;
  readonly draft: Pick<BranchProps, "address" | "branch" | "state" | "comments">;
  readonly archived: boolean;
}) {
  const parts = Map.groupBy(comments, ({ closes }) => {
    if (!closes) return "Stays open, but its sentence is gone";
    return state === "published" ? "Closed by this version" : closesText(archived);
  });
  return (
    <section aria-label="Comments" className="flex max-w-[880px] flex-col gap-6">
      {comments.length === 0 && <Empty title="No comment" description="This draft closes no comment." />}
      {[...parts].map(([title, part]) => (
        <div key={title} className="flex flex-col gap-4">
          <Text variant="heading" as="h2">
            {title} ({String(part.length)})
          </Text>
          {[...Map.groupBy(part, ({ video }) => video)].map(([video, own]) => (
            <div key={video} className="flex flex-col gap-2">
              <ListHeading>{own[0]?.title}</ListHeading>
              <ul className={LIST}>
                {own.map((comment) => (
                  <li key={comment.id} className={`px-4 py-3 ${ITEM}`}>
                    <MessageText
                      text={comment.text}
                      said={comment}
                      id={idIn(codeMode, comment)}
                      below={<DraftSaid capabilities={capabilities} comment={comment} />}
                      actions={
                        state === "open" &&
                        !archived &&
                        !comment.closes && (
                          <AskAgent
                            capabilities={capabilities}
                            prompt={commentPrompt({ address, branch }, comment, "gone")}
                          />
                        )
                      }
                    />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}

/** Puts the focus on an element that the page just made. */
const focusNow = (element: HTMLElement | null | undefined): void => element?.focus({ preventScroll: true });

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
          <div className="max-h-32 overflow-y-auto">
            <MessageText text={closing.text} said={closing} />
          </div>
        )}
      </ReasonDialog>
    ),
  };
}

/** The comments of a video that have their sentence in it, by chapter and then by sentence, in the order of the
 * video. */
function byChapter(sentences: readonly VideoSentence[], comments: readonly VideoComment[]) {
  const said = sentences.flatMap((at) => {
    const own = comments.filter(({ place }) => place?.chapter === at.chapter && place.number === at.number);
    return own.length === 0 ? [] : [{ at, comments: own }];
  });
  return [...Map.groupBy(said, ({ at }) => at.chapterNumber).values()];
}

/** The way from a comment to its sentence in the video, and back. When the top of the video is not in the window,
 * `go` moves the page there too. `button` then goes back to the same place in the list: it is in the first line
 * below the video. */
export function useWayBack() {
  /** Where the page was before it moved to the video, and the button of the sentence. */
  const [left, setLeft] = useState<{ readonly top: number; readonly button: HTMLElement } | null | undefined>(null);
  const go = ({ currentTarget: button }: MouseEvent<HTMLElement>, { chapterNumber, number }: VideoSentence): void => {
    const document = button.ownerDocument;
    goTo(document, { chapterNumber, number });
    const [frame, window] = [playerFrame(document), document.defaultView];
    if (frame == null || window == null || frame.getBoundingClientRect().top >= 0) return;
    setLeft({ top: window.scrollY, button });
    frame.scrollIntoView();
  };
  const back = (): void => {
    if (left == null) return;
    left.button.ownerDocument.defaultView?.scrollTo({ top: left.top });
    left.button.focus({ preventScroll: true });
    setLeft(null);
  };
  return {
    go,
    forget: (): void => setLeft(null),
    button:
      left == null ? null : (
        <Button ref={focusNow} variant="secondary" size="sm" onClick={back}>
          Back to the comment
        </Button>
      ),
  };
}

/** The open comments of a video, below it: a list for each chapter. Those that lost their sentence are first. A
 * click on the time of a sentence moves the video to it. */
export function VideoComments({
  capabilities,
  codeMode,
  address,
  archived,
  draft,
  sentences,
  comments,
  narrator,
  way: { go, forget },
  wayBack,
}: Pick<VideoProps, "address" | "sentences" | "comments"> & {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability>;
  readonly codeMode: boolean;
  /** The project is archived: nobody writes or closes a comment. */
  readonly archived: boolean;
  /** The draft of the page. */
  readonly draft: { readonly branch: string; readonly open: boolean } | null | undefined;
  /** The voice of the times. Null: the page does not know them, and shows a play button. */
  readonly narrator: string | null | undefined;
  readonly way: Pick<ReturnType<typeof useWayBack>, "go" | "forget">;
  /** The button of `useWayBack`, when the comments are the first thing below the video. */
  readonly wayBack: ReactNode | null | undefined;
}) {
  const { close, dialog } = useClosing(capabilities, address);
  const lost = comments.filter(({ place }) => place == null);
  const row = (comment: VideoComment) => (
    <MessageText
      text={comment.text}
      said={comment}
      id={idIn(codeMode, comment)}
      mark={comment.fixed ? <Badge variant="success">{closesText(archived)}</Badge> : null}
      below={comment.place == null ? oldSentence(comment) : null}
      actions={
        archived ? null : (
          <>
            {draft?.open !== false && (
              <AskAgent
                capabilities={capabilities}
                prompt={commentPrompt(
                  { address, branch: draft?.branch },
                  comment,
                  comment.place == null ? "gone" : "in the video",
                )}
              />
            )}
            <MessageAction
              icon="check"
              name="Close"
              onClick={() => {
                forget();
                close(comment);
              }}
            />
          </>
        )
      }
    />
  );
  return (
    <section aria-label="Comments" className="px-4 pt-3 pb-16 medium:px-aula-6 wide:px-aula-3">
      <div className="flex max-w-[880px] flex-col gap-4">
        <div className="flex h-8 items-center justify-between gap-3">
          <Text variant="heading" as="h2">
            Comments ({String(comments.length)})
          </Text>
          {wayBack}
        </div>
        {comments.length === 0 && (
          <Empty
            title="No open comment"
            {...(archived
              ? {}
              : { description: "To write one, press the speech balloon in the controls of the video." })}
          />
        )}
        {lost.length > 0 && (
          <div className="flex flex-col gap-2">
            <ListHeading>
              <span className="text-kumo-warning">
                {lost.length === 1 ? "Lost its sentence" : "Lost their sentences"}
              </span>
            </ListHeading>
            <ul className={LIST}>
              {lost.map((comment) => (
                <li key={comment.id} className={`py-3 pr-4 pl-15 upto640:pl-4 ${ITEM}`}>
                  {row(comment)}
                </li>
              ))}
            </ul>
          </div>
        )}
        {byChapter(sentences, comments).map((said) => {
          const chapter = said[0]?.at;
          return (
            <div key={chapter?.chapter} className="flex flex-col gap-2">
              <ListHeading>{`Chapter ${String(chapter?.chapterNumber)} · ${String(chapter?.title)}`}</ListHeading>
              <ul className={LIST}>
                {said.map(({ at, comments: own }) => (
                  <li key={at.number} className={`flex py-3 pr-4 ${ITEM}`}>
                    <button
                      type="button"
                      aria-label={`Go to ${placeOf(at, narrator)}`}
                      className="-my-3 flex w-15 flex-none cursor-pointer items-start border-0 bg-transparent py-3 pl-4 text-left text-accent tabular-nums hover:underline focus-visible:-outline-offset-4"
                      onClick={(event) => go(event, at)}
                    >
                      {startOf(at, narrator) ?? <Icon name="play" className="my-0.5" />}
                    </button>
                    <ul className="m-0 flex min-w-0 flex-1 list-none flex-col gap-4 p-0">
                      {own.map((comment) => (
                        <li key={comment.id}>{row(comment)}</li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      {dialog}
    </section>
  );
}

/** The open comments of the videos that the project does not have any more, on the page of the project: a list for
 * each video. */
export function DeletedVideoComments({
  capabilities,
  codeMode,
  address,
  archived,
  comments,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly codeMode: boolean;
  readonly address: string;
  /** The project is archived: nobody closes a comment. */
  readonly archived: boolean;
  readonly comments: readonly Comment[];
}) {
  const { close, dialog } = useClosing(capabilities, address);
  return (
    <>
      {comments.length > 0 && (
        <section aria-label="Comments on deleted videos" className="flex max-w-[880px] flex-col gap-5">
          <Text variant="heading" as="h2">
            Comments on deleted videos ({String(comments.length)})
          </Text>
          {[...Map.groupBy(comments, ({ video }) => video)].map(([video, own]) => (
            <div key={video} className="flex flex-col gap-2">
              <ListHeading>{video}</ListHeading>
              <ul className={LIST}>
                {own.map((comment) => (
                  <li key={comment.id} className={`px-4 py-3 ${ITEM}`}>
                    <MessageText
                      text={comment.text}
                      said={comment}
                      id={idIn(codeMode, comment)}
                      below={oldSentence(comment)}
                      actions={
                        archived ? null : <MessageAction icon="check" name="Close" onClick={() => close(comment)} />
                      }
                    />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}
      {dialog}
    </>
  );
}
