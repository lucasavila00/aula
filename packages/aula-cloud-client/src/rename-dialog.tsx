// The dialog that renames a project or a draft.
import { Input, LayerDialog } from "@cloudflare/kumo";
import { type FormEvent, useId } from "react";

/** The name in a form, with no space at its ends. */
function nameOf(event: FormEvent<HTMLFormElement>): string {
  event.preventDefault();
  const name = new FormData(event.currentTarget).get("name");
  return typeof name === "string" ? name.trim() : "";
}

/** The dialog that renames a project or a draft. Only the name changes: the id and the links stay. */
export function RenameDialog({
  name,
  pending,
  open,
  onOpenChange,
  onRename,
}: {
  name: string;
  /** True while the rename runs. */
  pending: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRename: (name: string) => Promise<void>;
}) {
  const form = useId();
  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    const next = nameOf(event);
    if (next !== "" && next !== name) await onRename(next);
    onOpenChange(false);
  };
  return (
    <LayerDialog open={open} onOpenChange={onOpenChange} dismissDisabled={pending}>
      <LayerDialog.Content size="sm">
        <LayerDialog.Title>Rename {name}</LayerDialog.Title>
        <LayerDialog.Description>The links do not change.</LayerDialog.Description>
        <LayerDialog.Body>
          <form id={form} onSubmit={(event) => void submit(event)}>
            <Input name="name" label="Name" defaultValue={name} required autoComplete="off" className="w-full" />
          </form>
        </LayerDialog.Body>
        <LayerDialog.Actions dismissLabel="Cancel">
          <LayerDialog.Action type="submit" form={form} variant="primary" loading={pending}>
            Rename
          </LayerDialog.Action>
        </LayerDialog.Actions>
      </LayerDialog.Content>
    </LayerDialog>
  );
}
