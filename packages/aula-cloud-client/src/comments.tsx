// The comments on the published videos: the list below a published video, and the comments of the deleted videos. The
// closed ones are in closed-comments.tsx, and the comments of a draft are in draft-comments.tsx.
import type { Capabilities } from "@beff/diy";
import { Badge, Empty, LayerCard, Text } from "@cloudflare/kumo";
import { CheckIcon, PlayIcon } from "@phosphor-icons/react";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { useState } from "react";

import type { ClipboardCapability, CloudInertiaCapability } from "./capabilities.ts";
import type { ClosedComments, Comment, OpenComment, VideoProps, VideoParagraph } from "./generated/contract.ts";
import { placeOf, startOf } from "./clock.ts";
import { ClosedRow, CommentsHead, useClosedList } from "./closed-comments.tsx";
import { ITEM, MessageAction, MessageText } from "./message.tsx";
import { oldParagraph, plural } from "./page-texts.ts";
import { AskAgent } from "./prompt-dialog.tsx";
import { commentPrompt } from "./prompts.ts";
import { ONLY_COMMENTS, ReasonDialog } from "./reason-dialog.tsx";
import type { BelowVideo } from "./way-back.tsx";

/** The warning of a published video whose open comments lost their paragraphs. */
export function LostComments({ count }: { readonly count: number }) {
  if (count === 0) return null;
  return <Badge variant="warning">{plural(count, "comment lost its sentence", "comments lost their sentences")}</Badge>;
}

/** The id of `comment`, in code mode. */
const idIn = (codeMode: boolean, { id }: Comment): string | null | undefined => (codeMode ? id : null);

/** The dialog that closes a comment on a published video, and the function that opens it. */
export function useClosing(
  capabilities: Capabilities<CloudInertiaCapability>,
  address: string,
  /** The comment is closed. */
  onClosed: () => void,
) {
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
          void action.submit(
            { address, comment: closing.id, text, back: url },
            {
              ...ONLY_COMMENTS,
              only: [...ONLY_COMMENTS.only, "closed"],
              ...sent,
              onSuccess: () => {
                sent.onSuccess();
                onClosed();
              },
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

/** The comments of a video that have their paragraph in it, by chapter and then by paragraph, in the order of the
 * video. */
function byChapter(paragraphs: readonly VideoParagraph[], comments: readonly OpenComment[]) {
  const said = paragraphs.flatMap((at) => {
    const own = comments.filter(({ place }) => place?.chapter === at.chapter && place.number === at.number);
    return own.length === 0 ? [] : [{ at, comments: own }];
  });
  return [...Map.groupBy(said, ({ at }) => at.chapterNumber).values()];
}

/** The comments of a published video, below it: a list of the open ones for each chapter, then the closed ones. Those that
 * lost their paragraph are first. A
 * click on the time of a paragraph moves the video to it. */
export function VideoComments({
  capabilities,
  codeMode,
  address,
  archived,
  comments,
  closed,
  video,
}: Pick<VideoProps, "address" | "comments" | "closed"> & {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability>;
  readonly codeMode: boolean;
  /** The project is archived: nobody writes or closes a comment. */
  readonly archived: boolean;
  readonly video: BelowVideo;
}) {
  const {
    paragraphs,
    narrator,
    way: { go, forget, button: wayBack },
  } = video;
  const list = useClosedList(capabilities, { address, link: video.link }, closed);
  const { close, dialog } = useClosing(capabilities, address, list.hide);
  const lost = comments.filter(({ place }) => place == null);
  const row = (comment: OpenComment) => (
    <MessageText
      text={comment.text}
      said={comment}
      id={idIn(codeMode, comment)}
      below={comment.place == null ? oldParagraph(comment) : null}
      actions={
        archived ? null : (
          <>
            <AskAgent
              capabilities={capabilities}
              prompt={commentPrompt({ address }, comment, comment.place == null ? "gone" : "in the video")}
            />
            <MessageAction
              icon={CheckIcon}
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
    <section aria-label="Comments">
      <div className="flex max-w-[880px] flex-col gap-4">
        <CommentsHead count={comments.length} closed={list.button}>
          {wayBack}
        </CommentsHead>
        {comments.length === 0 && list.items.length === 0 && (
          <Empty
            title="No open comment"
            {...(archived
              ? {}
              : { description: "To write one, press the speech balloon in the controls of the video." })}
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
              {lost.map((comment) => (
                <li key={comment.id} className={`py-3 pr-4 pl-15 upto640:pl-4 ${ITEM}`}>
                  {row(comment)}
                </li>
              ))}
            </LayerCard>
          </div>
        )}
        {byChapter(paragraphs, comments).map((said) => {
          const chapter = said[0]?.at;
          return (
            <div key={chapter?.chapter} className="flex flex-col gap-2 wrap-anywhere">
              <Text variant="secondary" size="sm" bold as="h3">
                {`Chapter ${String(chapter?.chapterNumber)} · ${String(chapter?.title)}`}
              </Text>
              <LayerCard render={<ul />}>
                {said.map(({ at, comments: own }) => (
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
                      {own.map((comment) => (
                        <li key={comment.id}>{row(comment)}</li>
                      ))}
                    </ul>
                  </li>
                ))}
              </LayerCard>
            </div>
          );
        })}
        {list.items.length > 0 && (
          <LayerCard render={<ul />}>
            {list.items.map((comment) => (
              <li key={comment.id} className={`px-4 py-3 ${ITEM}`}>
                <ClosedRow
                  capabilities={capabilities}
                  codeMode={codeMode}
                  address={address}
                  comment={comment}
                  video={video}
                />
              </li>
            ))}
          </LayerCard>
        )}
        {list.controls}
      </div>
      {dialog}
    </section>
  );
}

/** The comments of the videos that the project does not have any more, on the page of the project: a list of the open
 * ones for each video, then the closed ones. */
export function DeletedVideoComments({
  capabilities,
  codeMode,
  address,
  archived,
  comments,
  closed,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly codeMode: boolean;
  readonly address: string;
  /** The project is archived: nobody closes a comment. */
  readonly archived: boolean;
  readonly comments: readonly Comment[];
  readonly closed: ClosedComments;
}) {
  const list = useClosedList(capabilities, { address, link: null }, closed);
  const { close, dialog } = useClosing(capabilities, address, list.hide);
  return (
    <>
      {comments.length + closed.count > 0 && (
        <section aria-label="Comments on deleted videos" className="flex max-w-[880px] flex-col gap-5">
          <CommentsHead of="deleted videos" count={comments.length} closed={list.button} />
          {[...Map.groupBy(comments, ({ video }) => video)].map(([video, own]) => (
            <div key={video} className="flex flex-col gap-2 wrap-anywhere">
              <Text variant="secondary" size="sm" bold as="h3">
                {video}
              </Text>
              <LayerCard render={<ul />}>
                {own.map((comment) => (
                  <li key={comment.id} className={`px-4 py-3 ${ITEM}`}>
                    <MessageText
                      text={comment.text}
                      said={comment}
                      id={idIn(codeMode, comment)}
                      below={oldParagraph(comment)}
                      actions={
                        archived ? null : <MessageAction icon={CheckIcon} name="Close" onClick={() => close(comment)} />
                      }
                    />
                  </li>
                ))}
              </LayerCard>
            </div>
          ))}
          {list.items.length > 0 && (
            <LayerCard render={<ul />}>
              {list.items.map((comment) => (
                <li key={comment.id} className={`px-4 py-3 ${ITEM}`}>
                  <ClosedRow
                    capabilities={capabilities}
                    codeMode={codeMode}
                    address={address}
                    comment={comment}
                    on={`On the deleted video “${comment.video}”`}
                  />
                </li>
              ))}
            </LayerCard>
          )}
          {list.controls}
        </section>
      )}
      {dialog}
    </>
  );
}
