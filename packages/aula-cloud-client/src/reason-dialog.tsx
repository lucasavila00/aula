// The dialog with a text box: a person writes a comment on a video or starts a thread of a draft from the
// player, or says why they close a comment, or close a thread or open it again. The server refuses an empty
// text, and the reason shows at the field.
import { InputArea, LayerDialog } from "@cloudflare/kumo";
import { type FormEvent, type ReactNode, useId, useRef, useState } from "react";

/** What the dialog does when the server took the text, and when it refused it. */
export interface Sent {
  readonly onSuccess: () => void;
  readonly onError: (refused: Record<string, string>) => void;
}

/** The options of a post from the page of a video. It reads only the comments again: a new `frame` starts the
 * video again. */
export const ONLY_COMMENTS = { only: ["comments"], preserveScroll: true, preserveState: true };

export function ReasonDialog({
  title,
  description,
  label,
  start,
  action,
  pending,
  open,
  onOpenChange,
  onSend,
  children,
}: {
  readonly title: string;
  readonly description?: string | null | undefined;
  /** The label above the text box. */
  readonly label: string;
  /** The text that the box opens with. */
  readonly start?: string | null | undefined;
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
  const field = useRef<HTMLTextAreaElement>(null);
  const [error, setError] = useState<string | null | undefined>(null);
  const show = (next: boolean): void => {
    setError(null);
    onOpenChange(next);
  };
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const text = new FormData(event.currentTarget).get("text");
    if (typeof text !== "string" || pending) return;
    onSend(text, {
      onSuccess: () => show(false),
      onError: (refused) => {
        setError(refused["text"]);
        field.current?.focus();
      },
    });
  };
  return (
    <LayerDialog open={open} onOpenChange={show} dismissDisabled={pending}>
      <LayerDialog.Content size="sm" initialFocus={field}>
        <LayerDialog.Title>{title}</LayerDialog.Title>
        {description != null && <LayerDialog.Description>{description}</LayerDialog.Description>}
        <LayerDialog.Body>
          <div className="flex flex-col gap-4">
            {children}
            <form id={form} onSubmit={submit}>
              <InputArea
                ref={field}
                name="text"
                defaultValue={start ?? ""}
                // The caret starts after the text of the box.
                onFocus={({ currentTarget: box }) => {
                  if (box.value === start) box.setSelectionRange(start.length, start.length);
                }}
                label={label}
                required
                rows={start == null ? 3 : 6}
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
