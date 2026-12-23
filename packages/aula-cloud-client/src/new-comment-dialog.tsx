// The dialog of the comment button of the player: a comment on a sentence of the video. The arrows change the
// sentence of the dialog only: the video does not move.
import type { Capabilities } from "@beff/diy";
import { Button, InputArea, LayerDialog } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { Icon } from "aula-ui/icon";
import { type FormEvent, useId, useRef, useState } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import type { VideoProps } from "./generated/contract.ts";
import { clockOf } from "./page-texts.ts";

export function NewCommentDialog({
  capabilities,
  video: { address, commit, video, sentences },
  at,
  onAt,
  open,
  onOpenChange,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly video: Pick<VideoProps, "address" | "commit" | "video" | "sentences">;
  /** The index of the selected sentence in `sentences`. */
  readonly at: number;
  readonly onAt: (at: number) => void;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const { url } = usePage();
  const write = useAction(capabilities, "/actions/comment/write");
  const form = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [error, setError] = useState<string | null | undefined>(null);
  const sentence = sentences[at];
  const show = (next: boolean): void => {
    setError(null);
    onOpenChange(next);
  };
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const text = new FormData(event.currentTarget).get("text");
    if (sentence == null || typeof text !== "string" || write.pending) return;
    const { chapter, number } = sentence;
    void write.submit(
      { address, commit, video, chapter, number, text, back: url },
      {
        // Only the comments: a new `frame` starts the video again.
        only: ["comments"],
        preserveScroll: true,
        preserveState: true,
        onSuccess: () => show(false),
        onError: (refused) => {
          setError(refused["text"]);
          field.current?.focus();
        },
      },
    );
  };
  return (
    <LayerDialog open={open} onOpenChange={show} dismissDisabled={write.pending}>
      <LayerDialog.Content size="sm" initialFocus={field}>
        <LayerDialog.Title>New comment</LayerDialog.Title>
        <LayerDialog.Description>The comment goes on the sentence at this time.</LayerDialog.Description>
        <LayerDialog.Body>
          <form id={form} onSubmit={submit} className="flex flex-col gap-4">
            {sentence != null && (
              <div role="group" aria-label="Time" className="flex flex-col gap-2">
                <span aria-hidden="true" className="font-medium">
                  Time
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
                  <span className="tabular-nums">{clockOf(sentence.seconds)}</span>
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
            <InputArea
              ref={field}
              name="text"
              label="Comment"
              required
              rows={4}
              readOnly={write.pending}
              onChange={() => setError(null)}
              className="w-full"
              {...(error == null ? {} : { error })}
            />
          </form>
        </LayerDialog.Body>
        <LayerDialog.Actions dismissLabel="Cancel">
          <LayerDialog.Action type="submit" form={form} variant="primary" loading={write.pending}>
            Save
          </LayerDialog.Action>
        </LayerDialog.Actions>
      </LayerDialog.Content>
    </LayerDialog>
  );
}
