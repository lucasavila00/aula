// The comments on the videos: the list below a video, and what a draft does to the comments.
import type { Capabilities } from "@beff/diy";
import { Badge, Banner, Button } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import type { ReactNode } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import type { BranchProps, Comment, OpenComment, VideoProps } from "./generated/contract.ts";
import { clockOf, dayTime, plural, shortTime } from "./page-texts.ts";
import { CodeId } from "./videos.tsx";

/** The start of the id of a comment: a person gives it to an agent. */
const shortId = ({ id }: Comment): string => `#${id.slice(0, 8)}`;

/** The id of a comment, the person and the text, then a button at the end of the line. */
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
  readonly children: ReactNode;
}) {
  return (
    <li className="flex items-start gap-3">
      <div className="min-w-0 flex-1 wrap-anywhere">
        {label != null && `${label} `}
        <CodeId>{shortId(comment)}</CodeId> <span className="font-medium">{comment.person}</span>:{" "}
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

/** The comments that a draft fixes, then the warning of the comments whose sentence it removes. */
export function DraftComments({
  capabilities,
  draft: { address, branch, state, fixes, removed },
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly draft: Pick<BranchProps, "address" | "branch" | "state" | "fixes" | "removed">;
}) {
  const fix = useAction(capabilities, "/actions/draft/fix");
  const set = (comment: Comment, on: boolean) =>
    void fix.submit({ address, branch, comment: comment.id, fixes: on }, { preserveScroll: true, preserveState: true });
  return (
    <>
      <ul aria-label="Comments that this draft fixes" className="flex flex-col gap-2 empty:hidden">
        {fixes.map((comment) => (
          <CommentRow key={comment.id} label="Fixes" comment={comment}>
            {state !== "published" && (
              <Button variant="ghost" size="sm" disabled={fix.pending} onClick={() => set(comment, false)}>
                Remove
              </Button>
            )}
          </CommentRow>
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
                    <Button variant="secondary" size="sm" disabled={fix.pending} onClick={() => set(comment, true)}>
                      This draft fixes it
                    </Button>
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

/** Where a video says the sentence of a comment, or the old sentence. */
const placeOf = ({ place, sentence }: OpenComment): string =>
  place == null
    ? `The video does not have this sentence any more: “${sentence}”`
    : [clockOf(place.seconds), `“${sentence}”`].filter((part) => part !== "").join(" · ");

/** The open comments of a video, below it. Those that lost their sentence are first. */
export function VideoComments({
  capabilities,
  address,
  comments,
}: Pick<VideoProps, "address" | "comments"> & { readonly capabilities: Capabilities<CloudInertiaCapability> }) {
  const { url } = usePage();
  const close = useAction(capabilities, "/actions/comment/close");
  return (
    <section
      aria-label="Comments"
      className="max-h-[40dvh] flex-none overflow-y-auto border-t border-kumo-hairline bg-kumo-base px-4 py-3"
    >
      {comments.length === 0 ? (
        <p className="m-0 text-kumo-subtle">No open comments.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {comments.map((comment) => (
            <CommentRow
              key={comment.id}
              comment={comment}
              below={
                <>
                  {placeOf(comment)} ·{" "}
                  <time dateTime={comment.time} title={shortTime(comment.time)}>
                    {dayTime(comment.time)}
                  </time>
                </>
              }
            >
              <Button
                variant="secondary"
                size="sm"
                disabled={close.pending}
                onClick={() =>
                  // Only the comments: a new `frame` starts the video again.
                  void close.submit(
                    { address, comment: comment.id, back: url },
                    { only: ["comments"], preserveScroll: true, preserveState: true },
                  )
                }
              >
                Close
              </Button>
            </CommentRow>
          ))}
        </ul>
      )}
    </section>
  );
}
