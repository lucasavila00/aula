// The dialog that closes a comment. A person closes it only with an answer: the server refuses an empty one,
// and the reason shows at the field.
import type { Capabilities } from "@beff/diy";
import { InputArea, LayerDialog } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { type FormEvent, useId, useState } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import type { Comment } from "./generated/contract.ts";

export function CloseCommentDialog({
  capabilities,
  address,
  comment,
  open,
  onOpenChange,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly address: string;
  /** None before the first opening. */
  readonly comment: Comment | null | undefined;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const { url } = usePage();
  const close = useAction(capabilities, "/actions/comment/close");
  const form = useId();
  const [error, setError] = useState<string | null | undefined>(null);
  const show = (next: boolean): void => {
    setError(null);
    onOpenChange(next);
  };
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const text = new FormData(event.currentTarget).get("text");
    if (comment == null || typeof text !== "string" || close.pending) return;
    void close.submit(
      { address, comment: comment.id, text, back: url },
      {
        // Only the comments: a new `frame` starts the video again.
        only: ["comments"],
        preserveScroll: true,
        preserveState: true,
        onSuccess: () => show(false),
        onError: (refused) => setError(refused["text"]),
      },
    );
  };
  return (
    <LayerDialog open={open} onOpenChange={show} dismissDisabled={close.pending}>
      <LayerDialog.Content size="sm">
        <LayerDialog.Title>Close this comment</LayerDialog.Title>
        <LayerDialog.Body>
          <div className="flex flex-col gap-4">
            {comment != null && (
              <div className="wrap-anywhere">
                <span className="font-medium">{comment.person}</span>:{" "}
                <span className="whitespace-pre-wrap">{comment.text}</span>
                <p className="m-0 text-kumo-subtle">“{comment.sentence}”</p>
              </div>
            )}
            <form id={form} onSubmit={submit}>
              <InputArea
                name="text"
                label="Why do you close it?"
                required
                rows={3}
                readOnly={close.pending}
                onChange={() => setError(null)}
                className="w-full"
                {...(error == null ? {} : { error })}
              />
            </form>
          </div>
        </LayerDialog.Body>
        <LayerDialog.Actions dismissLabel="Cancel">
          <LayerDialog.Action type="submit" form={form} variant="primary" loading={close.pending}>
            Close comment
          </LayerDialog.Action>
        </LayerDialog.Actions>
      </LayerDialog.Content>
    </LayerDialog>
  );
}
