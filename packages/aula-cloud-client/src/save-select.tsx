// A select that saves at once. The place posts the choice, and says while it saves and why the server refused it. A select of a
// form or of a filter is Kumo's `Select`.
import { Select } from "@cloudflare/kumo";
import { useState } from "react";

type SaveSelectProps<Value extends string> = {
  readonly label: string;
  /** The choices, in their order. A person cannot choose a value that has no text. */
  readonly items: Readonly<Partial<Record<Value, string>>>;
  /** The saved value. */
  readonly value: Value;
  /** The choice is on its way to the server. The select shows it, and takes no other. */
  readonly pending: boolean;
  /** Runs only for a choice that is not the saved value. */
  readonly onSave: (next: Value) => void;
  /** Why the server refused the last choice. */
  readonly error?: string | null | undefined;
  /** The id of the text that says what the saved value means. */
  readonly describedBy?: string | null | undefined;
  /** The width of the control. By default, it fills its container. The error can be wider. */
  readonly width?: "w-28" | null | undefined;
};

export function SaveSelect<Value extends string>({
  label,
  items,
  value,
  pending,
  onSave,
  error,
  describedBy,
  width,
}: SaveSelectProps<Value>) {
  const [chosen, setChosen] = useState<Value>(value);
  const [open, setOpen] = useState(false);
  return (
    <Select<Value>
      aria-label={label}
      className={`${width ?? "w-full"} ${pending ? "cursor-not-allowed opacity-50" : ""}`}
      items={items}
      value={pending ? chosen : value}
      // Not `disabled`: the select would lose the focus of the keyboard at each choice. A read-only select still opens its list.
      readOnly={pending}
      open={open}
      onOpenChange={(next) => setOpen(next && !pending)}
      onValueChange={(next) => {
        if (next == null || next === value) return;
        setChosen(next);
        onSave(next);
      }}
      // Kumo gives an `aria-describedby` of the select to no element.
      {...(describedBy == null ? {} : { render: <button type="button" aria-describedby={describedBy} /> })}
      {...(error == null ? {} : { error: { message: <span role="alert">{error}</span>, match: true } })}
    />
  );
}
