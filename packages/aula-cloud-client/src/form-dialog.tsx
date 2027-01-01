// A dialog with a form. The place has the fields, and shows the errors of the server at them.
import { LayerDialog } from "@cloudflare/kumo";
import { type FormEvent, type ReactNode, type RefObject, useId } from "react";
import type { CloudStrings } from "./ui-catalog/index.ts";

export function FormDialog({
  strings,
  title,
  action,
  pending,
  open,
  onOpenChange,
  field,
  onSubmit,
  children,
}: {
  readonly strings: CloudStrings;
  readonly title: string;
  /** The text of the button that sends the form. */
  readonly action: string;
  /** The form is on its way to the server: the dialog stays open, and sends no other. */
  readonly pending: boolean;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** The field that has the focus when the dialog opens. */
  readonly field: RefObject<HTMLInputElement | null | undefined>;
  readonly onSubmit: () => void;
  /** The fields. */
  readonly children: ReactNode;
}) {
  const form = useId();
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!pending) onSubmit();
  };
  return (
    <LayerDialog open={open} onOpenChange={onOpenChange} dismissDisabled={pending}>
      <LayerDialog.Content size="sm" initialFocus={() => field.current ?? true}>
        <LayerDialog.Title>
          <span className="wrap-anywhere">{title}</span>
        </LayerDialog.Title>
        <LayerDialog.Body>
          {/* The server checks the fields: the browser shows no message of its own. */}
          <form id={form} noValidate onSubmit={submit} className="flex flex-col gap-4">
            {children}
          </form>
        </LayerDialog.Body>
        <LayerDialog.Actions dismissLabel={strings.names.cancel}>
          <LayerDialog.Action type="submit" form={form} variant="primary" loading={pending}>
            {action}
          </LayerDialog.Action>
        </LayerDialog.Actions>
      </LayerDialog.Content>
    </LayerDialog>
  );
}
