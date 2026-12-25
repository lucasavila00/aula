// The dialog of the comment button on a published video: a comment on a sentence of the video. The dialog
// leaves the video free. The arrows move the video too: the person sees the picture that the comment is about.
import type { Capabilities } from "@beff/diy";
import { Button } from "@cloudflare/kumo";
import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import type { MouseEvent } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import type { VideoProps } from "./generated/contract.ts";
import { placeOf } from "./clock.ts";
import { goTo } from "./player-messages.ts";
import { type Field, ONLY_COMMENTS, ReasonDialog } from "./reason-dialog.tsx";

export function NewCommentDialog({
  capabilities,
  video: { address, commit, video, sentences },
  narrator,
  at,
  onAt,
  field,
  open,
  onOpenChange,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly video: Pick<VideoProps, "address" | "commit" | "video" | "sentences">;
  /** The voice of the time. Null: the page does not know the time, and shows the chapter. */
  readonly narrator: string | null | undefined;
  /** The index of the selected sentence in `sentences`. */
  readonly at: number;
  readonly onAt: (at: number) => void;
  /** The text box. */
  readonly field: Field;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const { url } = usePage();
  const write = useAction(capabilities, "/actions/comment/write");
  const sentence = sentences[at];
  const move = (next: number) => (event: MouseEvent) => {
    const to = sentences[next];
    if (to == null) return;
    onAt(next);
    goTo(event.currentTarget.ownerDocument, { chapterNumber: to.chapterNumber, number: to.number });
  };
  return (
    <ReasonDialog
      title="New comment"
      label="Comment"
      action="Save"
      pending={write.pending}
      besideVideo={field}
      open={open}
      onOpenChange={onOpenChange}
      onSend={(text, sent) => {
        if (sentence == null) return;
        const { chapter, number } = sentence;
        const comment = { address, commit, video, chapter, number, text, back: url };
        void write.submit(comment, { ...ONLY_COMMENTS, ...sent });
      }}
    >
      {sentence != null && (
        <div role="group" aria-label="Sentence" className="flex flex-col gap-2">
          <div className="flex items-center gap-3">
            <Button
              shape="square"
              variant="secondary"
              aria-label="The sentence before"
              disabled={at === 0}
              onClick={move(at - 1)}
              icon={<CaretLeftIcon aria-hidden="true" size={16} />}
            />
            <span className="tabular-nums">{placeOf(sentence, narrator)}</span>
            <Button
              shape="square"
              variant="secondary"
              aria-label="The next sentence"
              disabled={at === sentences.length - 1}
              onClick={move(at + 1)}
              icon={<CaretRightIcon aria-hidden="true" size={16} />}
            />
            <span className="min-w-0 text-kumo-subtle wrap-anywhere">
              {`${String(sentence.chapterNumber)}. ${sentence.title}`}
            </span>
          </div>
          <p
            aria-live="polite"
            className="m-0 max-h-22 overflow-y-auto rounded-lg bg-page-canvas px-3 py-2 wrap-anywhere"
          >
            “{sentence.text}”
          </p>
        </div>
      )}
    </ReasonDialog>
  );
}
