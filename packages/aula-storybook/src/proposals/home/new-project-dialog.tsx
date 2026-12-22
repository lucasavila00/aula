// The dialog New project, from the home page with projects and from the one with none. It asks for
// the name only. The address follows the name, and Edit opens it as a field.
import { Input, LayerDialog } from "@cloudflare/kumo";
import { type FormEvent, useId, useRef, useState } from "react";

import { INSTALL, slugOf, typedSlug } from "./address.ts";

/** What the dialog creates: the name, and the last part of the address. */
export interface NewProject {
  readonly id: string;
  readonly name: string;
}

/** Puts the focus in a field when it opens. */
const focus = (field: HTMLInputElement | null | undefined): void => field?.focus();

export function NewProjectDialog({
  open,
  pending,
  taken,
  onOpenChange,
  onCreate,
}: {
  readonly open: boolean;
  /** True while the project is created. */
  readonly pending: boolean;
  /** The address that the host refused, because another project has it. */
  readonly taken: string | null | undefined;
  readonly onOpenChange: (open: boolean) => void;
  readonly onCreate: (project: NewProject) => void;
}) {
  const form = useId();
  const nameField = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  /** The last part of the address that the person typed, or null while it follows the name. */
  const [typed, setTyped] = useState<string | null | undefined>(null);
  const [noName, setNoName] = useState(false);
  const id = typed ?? slugOf(name);
  const isTaken = taken != null && slugOf(id) === taken;
  const addressError = isTaken
    ? "Another project has this address. Change it."
    : typed === ""
      ? "Type an address with the letters a to z."
      : null;
  const rule = (
    <span className="wrap-anywhere">
      {INSTALL}/projects/<b className="font-semibold text-kumo-default">{id}</b>
      <br />
      The address never changes later.
    </span>
  );
  const close = (): void => {
    setName("");
    setTyped(null);
    setNoName(false);
    onOpenChange(false);
  };
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (pending) return;
    if (name.trim() === "") {
      setNoName(true);
      nameField.current?.focus();
      return;
    }
    // A name with no Latin letter gives no address: the person types one.
    if (slugOf(id) === "") setTyped("");
    else onCreate({ id: slugOf(id), name: name.trim() });
  };
  return (
    <LayerDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      dismissDisabled={pending}
    >
      <LayerDialog.Content size="sm" initialFocus={nameField}>
        <LayerDialog.Title>New project</LayerDialog.Title>
        <LayerDialog.Body>
          <form id={form} noValidate onSubmit={submit} className="flex flex-col gap-4 font-app">
            <Input
              ref={nameField}
              label="Name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setNoName(false);
              }}
              readOnly={pending}
              autoComplete="off"
              className="w-full"
              {...(noName ? { error: "Type a name." } : {})}
            />
            {typed == null && !isTaken ? (
              <p className="m-0 flex items-baseline gap-2 text-[13px] leading-5 text-kumo-subtle">
                <span className="min-w-0 wrap-anywhere">
                  {INSTALL}/projects/{id}
                </span>
                {name.trim() !== "" && (
                  <button
                    type="button"
                    className="cursor-pointer border-0 bg-transparent p-0 font-medium text-accent hover:underline"
                    aria-label="Edit the address"
                    disabled={pending}
                    onClick={() => setTyped(id)}
                  >
                    Edit
                  </button>
                )}
              </p>
            ) : (
              <div className="flex flex-col gap-1">
                <Input
                  ref={focus}
                  label="Address"
                  description={rule}
                  value={id}
                  onChange={(event) => setTyped(typedSlug(event.target.value))}
                  readOnly={pending}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  className="w-full"
                  {...(addressError == null ? {} : { error: addressError })}
                />
                {/* Kumo shows the error in the place of the description. */}
                {addressError != null && <p className="m-0 text-[13px] leading-5 text-kumo-subtle">{rule}</p>}
              </div>
            )}
          </form>
        </LayerDialog.Body>
        <LayerDialog.Actions dismissLabel="Cancel">
          <LayerDialog.Action type="submit" form={form} loading={pending}>
            Create project
          </LayerDialog.Action>
        </LayerDialog.Actions>
      </LayerDialog.Content>
    </LayerDialog>
  );
}
