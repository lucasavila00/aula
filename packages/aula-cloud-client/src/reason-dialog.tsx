// The dialog with a text box: a person writes an issue on a video or starts a thread of a draft from the
// player, or says why they close an issue, or close a thread or open it again. The server refuses an empty
// text, and the reason shows at the field. The browser keeps a text that is not sent (texts.ts).
import type { Capabilities } from "@beff/diy";
import { InputArea, LayerDialog } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { focusAfterDialog } from "aula-ui/dialog-focus";
import { type ComponentProps, type FormEvent, type ReactNode, useId, useRef, useState } from "react";

import type { TextsCapability } from "./capabilities.ts";
import { textErrorsParser, type TopBarData } from "./generated/contract.ts";
import { keyOf, type TextBox } from "./texts.ts";

/** The text box of a dialog. */
export const useField = () => useRef<HTMLTextAreaElement>(null);
export type Field = ReturnType<typeof useField>;

/** The place of a dialog that leaves the video free: at the bottom of the window, and on a wide window over the
 * panel of the player, at the right of the picture. The page behind it stays clear, and a person can use it. */
const BESIDE_VIDEO =
  "[&_[data-layer-dialog-backdrop]]:hidden [&_:has(>[role=dialog])]:pointer-events-none [&_:has(>[role=dialog])]:sm:items-end [&_:has(>[role=dialog])]:wide:justify-end [&_:has(>[role=dialog])]:wide:px-3 [&_:has(>[role=dialog])]:wide:pb-[76px] [&_[role=dialog]]:pointer-events-auto [&_[role=dialog]]:wide:max-w-[348px]";

/** What the dialog does when the server took the text, when it refused it, and when no answer came. */
export interface Sent {
  readonly onSuccess: () => void;
  readonly onError: (refused: Record<string, string>) => void;
  readonly onHttpException: () => void;
  readonly onNetworkError: () => void;
  readonly onCancel: () => void;
}

/** The options of a post from the page of a video. It reads only the issues again: a new `frame` starts the
 * video again. */
export const ONLY_ISSUES = { only: ["issues", "draftIssues"], preserveScroll: true, preserveState: true };
/** The options of a post about a thread of a draft, from the page of the draft or of its video. An open thread
 * stops Publish: the page of the draft reads `notPublishable` again too. The page of the video does not have it. */
export const ONLY_THREADS = { ...ONLY_ISSUES, only: ["threads", "notPublishable"] };

/** The text box. It starts with the text of `saved`, and then it has its own text. */
function TextInput({ saved, ...props }: ComponentProps<typeof InputArea> & { readonly saved: () => string }) {
  const [text] = useState(saved);
  return <InputArea {...props} defaultValue={text} />;
}

export function ReasonDialog({
  capabilities,
  textKey,
  title,
  label,
  action,
  pending,
  open,
  onOpenChange,
  onSend,
  besideVideo,
  finalFocus,
  children,
}: {
  readonly capabilities: Capabilities<TextsCapability>;
  /** What the text is about: the box has the text that the person wrote there and did not send. */
  readonly textKey: TextBox;
  readonly title: string;
  /** The label above the text box. */
  readonly label: string;
  /** The text of the button. */
  readonly action: string;
  readonly pending: boolean;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Posts the text. The functions of `sent` are options of the post. */
  readonly onSend: (text: string, sent: Sent) => void;
  /** The text is about what the video shows: the dialog leaves the video free. The value is the text box, so that
   * the page can give it the focus again. */
  readonly besideVideo?: Field | null | undefined;
  /** What gets the focus after the dialog. The default is the element that had it before. */
  readonly finalFocus?: (() => HTMLElement | null | undefined) | null | undefined;
  /** What the text is about. */
  readonly children?: ReactNode | null | undefined;
}) {
  const { bar } = usePage<{ bar: TopBarData }>().props;
  // Only a person who signed in opens a dialog.
  const key = keyOf(bar.user ?? "", textKey);
  const form = useId();
  const own = useField();
  const field = besideVideo ?? own;
  const [place, setPlace] = useState<HTMLElement | null | undefined>(null);
  const [error, setError] = useState<string | null | undefined>(null);
  const show = (next: boolean): void => {
    setError(null);
    onOpenChange(next);
  };
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const text = new FormData(event.currentTarget).get("text");
    if (typeof text !== "string" || pending) return;
    capabilities.texts.send(key, text);
    const notTaken = (): void => capabilities.texts.notTaken(key);
    onSend(text, {
      // Also after `onHttpException`, with an error page: the text is then in the storage already.
      onSuccess: () => {
        capabilities.texts.taken(key);
        show(false);
      },
      onHttpException: notTaken,
      onNetworkError: notTaken,
      onCancel: notTaken,
      onError: (refused) => {
        notTaken();
        setError(textErrorsParser.parse(refused).text);
        field.current?.focus();
      },
    });
  };
  return (
    <>
      {besideVideo != null && <div ref={setPlace} className={BESIDE_VIDEO} />}
      <LayerDialog
        open={open}
        onOpenChange={show}
        dismissDisabled={pending}
        {...(besideVideo == null ? {} : { modal: false, disablePointerDismissal: true })}
      >
        <LayerDialog.Content
          size="sm"
          initialFocus={field}
          finalFocus={finalFocus == null ? true : () => focusAfterDialog(finalFocus())}
          {...(place == null ? {} : { container: place })}
        >
          <LayerDialog.Title>{title}</LayerDialog.Title>
          <LayerDialog.Body>
            <div className="flex flex-col gap-4">
              {children}
              <form id={form} onSubmit={submit}>
                <TextInput
                  key={key}
                  saved={() => capabilities.texts.read(key)}
                  ref={field}
                  name="text"
                  label={label}
                  required
                  rows={3}
                  readOnly={pending}
                  onChange={(event) => {
                    setError(null);
                    capabilities.texts.write(key, event.currentTarget.value);
                  }}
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
    </>
  );
}
