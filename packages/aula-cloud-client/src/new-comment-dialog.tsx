// The dialog of the comment button on a published video: a comment on a sentence of the video. The arrows change
// the sentence of the dialog only: the video does not move.
import type { Capabilities } from "@beff/diy";
import { Button } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { Icon } from "aula-ui/icon";

import type { CloudInertiaCapability } from "./capabilities.ts";
import type { VideoProps } from "./generated/contract.ts";
import { startOf } from "./clock.ts";
import { ONLY_COMMENTS, ReasonDialog } from "./reason-dialog.tsx";

export function NewCommentDialog({
  capabilities,
  video: { address, commit, video, sentences },
  narrator,
  at,
  onAt,
  open,
  onOpenChange,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly video: Pick<VideoProps, "address" | "commit" | "video" | "sentences">;
  /** The voice of the time. Null: the page does not know the time, and shows only the chapter. */
  readonly narrator: string | null | undefined;
  /** The index of the selected sentence in `sentences`. */
  readonly at: number;
  readonly onAt: (at: number) => void;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const { url } = usePage();
  const write = useAction(capabilities, "/actions/comment/write");
  const sentence = sentences[at];
  return (
    <ReasonDialog
      title="New comment"
      description="The comment goes on this sentence."
      label="Comment"
      action="Save"
      pending={write.pending}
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
          <span aria-hidden="true" className="font-medium">
            Sentence
          </span>
          <div className="flex items-center gap-3">
            <Button
              shape="square"
              variant="secondary"
              aria-label="The sentence before"
              disabled={at === 0}
              onClick={() => onAt(at - 1)}
              icon={<Icon name="caret-left" />}
            />
            <span className="tabular-nums">{startOf(sentence, narrator)}</span>
            <Button
              shape="square"
              variant="secondary"
              aria-label="The next sentence"
              disabled={at === sentences.length - 1}
              onClick={() => onAt(at + 1)}
              icon={<Icon name="caret-right" />}
            />
            <span className="min-w-0 text-kumo-subtle wrap-anywhere">
              {`${String(sentence.chapterNumber)}. ${sentence.title}`}
            </span>
          </div>
          <p
            aria-live="polite"
            className="m-0 max-h-32 overflow-y-auto rounded-lg bg-page-canvas px-3 py-2 wrap-anywhere"
          >
            “{sentence.text}”
          </p>
        </div>
      )}
    </ReasonDialog>
  );
}
