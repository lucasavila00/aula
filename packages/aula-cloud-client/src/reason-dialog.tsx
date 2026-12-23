// The dialog that asks why: a person closes a comment on a video, or closes a thread of a draft or opens it
// again. The server refuses an empty text, and the reason shows at the field.
import { InputArea, LayerDialog } from "@cloudflare/kumo";
import { type FormEvent, type ReactNode, useId, useState } from "react";

/** What the dialog does when the server took the text, and when it refused it. */
export interface Sent {
  readonly onSuccess: () => void;
  readonly onError: (refused: Record<string, string>) => void;
}

export function ReasonDialog({
  title,
  label,
  action,
  pending,
  open,
  onOpenChange,
  onSend,
  children,
}: {
  readonly title: string;
  /** The question above the text box. */
  readonly label: string;
  /** The text of the button. */
  readonly action: string;
  readonly pending: boolean;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Posts the text. The two functions of `sent` are options of the post. */
  readonly onSend: (text: string, sent: Sent) => void;
  /** What the text is about. */
  readonly children?: ReactNode | null | undefined;
}) {
  const form = useId();
  const [error, setError] = useState<string | null | undefined>(null);
  const show = (next: boolean): void => {
    setError(null);
    onOpenChange(next);
  };
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const text = new FormData(event.currentTarget).get("text");
    if (typeof text !== "string" || pending) return;
    onSend(text, { onSuccess: () => show(false), onError: (refused) => setError(refused["text"]) });
  };
  return (
    <LayerDialog open={open} onOpenChange={show} dismissDisabled={pending}>
      <LayerDialog.Content size="sm">
        <LayerDialog.Title>{title}</LayerDialog.Title>
        <LayerDialog.Body>
          <div className="flex flex-col gap-4">
            {children}
            <form id={form} onSubmit={submit}>
              <InputArea
                name="text"
                label={label}
                required
                rows={3}
                readOnly={pending}
                onChange={() => setError(null)}
                className="w-full"
                {...(error == null ? {} : { error })}
              />
            </form>
          </div>
        </LayerDialog.Body>
        <LayerDialog.Actions dismissLabel="Cancel">
          <LayerDialog.Action type="submit" form={form} variant="primary" loading={pending}>
            {action}
          </LayerDialog.Action>
        </LayerDialog.Actions>
      </LayerDialog.Content>
    </LayerDialog>
  );
}
