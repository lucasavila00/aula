// The dialog with a text box: a person writes an issue on a video or a comment on a draft, answers a comment, or
// says why they close an issue, or close a comment or open it again. The server refuses an empty text, and the reason shows at the field. The browser keeps a text that is not sent (texts.ts).
import type { Capabilities } from "@beff/diy";
import { InputArea, LayerDialog } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { focusAfterDialog } from "aula-ui/dialog-focus";
import { type ComponentProps, type FormEvent, type ReactNode, useId, useRef, useState } from "react";

import type { TextsCapability } from "./capabilities.ts";
import { textErrorsParser, type TopBarData } from "./generated/contract.ts";
import { textOfRefusal } from "./refusals.ts";
import { keyOf, subjectOf, type TextBox } from "./texts.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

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
  readonly onError: (refused: Record<string, unknown>) => void;
  readonly onHttpException: () => void;
  readonly onNetworkError: () => void;
  readonly onCancel: () => void;
}

/** The options of a post from the page of a video. It reads only the issues again: a new `frame` starts the
 * video again. */
export const ONLY_ISSUES = { only: ["issues"], preserveScroll: true, preserveState: true };
/** The options of a post about a comment on a draft, from the page of the draft or of its video. An open comment
 * stops Publish: the page of the draft reads `notPublishable` again too. The page of the video has `otherOpenComments`. */
export const ONLY_COMMENTS = { ...ONLY_ISSUES, only: ["comments", "otherOpenComments", "notPublishable"] };

/** The form with the text box. It starts with the text that the browser keeps for `textKey`, and then it has its own text.
 * The key in the storage stays the same while the dialog is open: the page can load again with a new address of the
 * project while the person writes. */
function TextForm({
  capabilities,
  strings,
  textKey,
  id,
  label,
  field,
  pending,
  onSend,
  onTaken,
}: Pick<ComponentProps<typeof ReasonDialog>, "strings" | "textKey" | "label" | "pending" | "onSend"> & {
  readonly capabilities: Capabilities<TextsCapability>;
  readonly id: string;
  readonly field: Field;
  /** The server took the text. */
  readonly onTaken: () => void;
}) {
  const { bar } = usePage<{ bar: TopBarData }>().props;
  // Only a person who signed in opens a dialog.
  const [key] = useState(() => keyOf(bar.user ?? "", textKey));
  const [saved] = useState(() => capabilities.texts.read(key));
  const [error, setError] = useState<string | null | undefined>(null);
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
        onTaken();
      },
      onHttpException: notTaken,
      onNetworkError: notTaken,
      onCancel: notTaken,
      onError: (refused) => {
        notTaken();
        setError(textOfRefusal(strings, textErrorsParser.parse(refused).text));
        field.current?.focus();
      },
    });
  };
  return (
    <form id={id} noValidate onSubmit={submit}>
      <InputArea
        defaultValue={saved}
        ref={field}
        name="text"
        label={label}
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
  );
}

export function ReasonDialog({
  capabilities,
  strings,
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
  readonly strings: CloudStrings;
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
  const form = useId();
  const own = useField();
  const field = besideVideo ?? own;
  const [place, setPlace] = useState<HTMLElement | null | undefined>(null);
  return (
    <>
      {besideVideo != null && <div ref={setPlace} className={BESIDE_VIDEO} />}
      <LayerDialog
        open={open}
        onOpenChange={onOpenChange}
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
              <TextForm
                key={subjectOf(textKey)}
                capabilities={capabilities}
                strings={strings}
                textKey={textKey}
                id={form}
                label={label}
                field={field}
                pending={pending}
                onSend={onSend}
                onTaken={() => onOpenChange(false)}
              />
            </div>
          </LayerDialog.Body>
          <LayerDialog.Actions dismissLabel={strings.names.cancel}>
            <LayerDialog.Action type="submit" form={form} variant="primary" loading={pending}>
              {action}
            </LayerDialog.Action>
          </LayerDialog.Actions>
        </LayerDialog.Content>
      </LayerDialog>
    </>
  );
}
