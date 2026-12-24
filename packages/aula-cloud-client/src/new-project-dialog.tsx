// The dialog New project of the home page. It asks for the name only. The address of the project
// follows the name, and Edit opens it as a field. The server checks both: each refusal shows at its
// field. After the creation, the page of the project opens, with the focus on its title.
import type { Capabilities } from "@beff/diy";
import { LayerDialog } from "@cloudflare/kumo";
import { useAction } from "aula-inertia/react";
import { type FormEvent, useId, useRef, useState } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import { projectErrorsParser } from "./generated/contract.ts";
import { AddressField, addressStart, NameField } from "./project-fields.tsx";

/** The address while a person types it: lowercase letters and digits with no accent, joined by `-`. */
const typedAddress = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-/, "")
    .slice(0, 63);

/** The address that a name gives. */
const addressOf = (name: string): string => typedAddress(name).replace(/-$/, "");

/** Puts the focus in a field when it opens. */
const focus = (field: HTMLInputElement | null | undefined): void => field?.focus();

export function NewProjectDialog({
  capabilities,
  app,
  open,
  onOpenChange,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  /** The origin of the app: the start of the address. */
  readonly app: string;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const create = useAction(capabilities, "/actions/project/create");
  const form = useId();
  const nameField = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  /** The address that the person types, or null while it follows the name. */
  const [typed, setTyped] = useState<string | null | undefined>(null);
  const [nameError, setNameError] = useState<string | null | undefined>(null);
  const [addressError, setAddressError] = useState<string | null | undefined>(null);
  const address = typed ?? addressOf(name);

  const close = (): void => {
    setName("");
    setTyped(null);
    setNameError(null);
    setAddressError(null);
    onOpenChange(false);
  };
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (create.pending) return;
    const page = event.currentTarget.ownerDocument;
    const asked = addressOf(address);
    void create.submit(
      { address: asked, name: name.trim() },
      {
        onSuccess: () => page.querySelector("h1")?.focus(),
        onError: (refused) => {
          const errors = projectErrorsParser.parse(refused);
          const noName = errors.name != null;
          setNameError(errors.name);
          // With no name there is no address yet: only the name is missing.
          if (errors.address != null && !(noName && typed == null)) {
            setAddressError(errors.address);
            setTyped(asked);
          }
          // A field that opens now takes the focus itself.
          page.querySelector<HTMLInputElement>(noName ? "input[name=name]" : "input[name=address]")?.focus();
        },
      },
    );
  };
  return (
    <LayerDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      dismissDisabled={create.pending}
    >
      <LayerDialog.Content size="sm" initialFocus={nameField}>
        <LayerDialog.Title>New project</LayerDialog.Title>
        <LayerDialog.Body>
          <form id={form} noValidate onSubmit={submit} className="flex flex-col gap-4">
            <NameField
              ref={nameField}
              value={name}
              onChange={(value) => {
                setName(value);
                setNameError(null);
              }}
              error={nameError}
              readOnly={create.pending}
            />
            {typed == null ? (
              <p className="m-0 flex items-baseline gap-2 text-[13px] leading-5 text-kumo-subtle">
                <span className="min-w-0 wrap-anywhere">
                  {addressStart(app)}
                  {address}
                </span>
                {name.trim() !== "" && (
                  <button
                    type="button"
                    className="cursor-pointer border-0 bg-transparent p-0 font-medium text-accent hover:underline"
                    aria-label="Edit the address"
                    disabled={create.pending}
                    onClick={() => setTyped(address)}
                  >
                    Edit
                  </button>
                )}
              </p>
            ) : (
              <AddressField
                ref={focus}
                app={app}
                value={address}
                onChange={(value) => {
                  setTyped(typedAddress(value));
                  setAddressError(null);
                }}
                error={addressError}
                readOnly={create.pending}
              />
            )}
          </form>
        </LayerDialog.Body>
        <LayerDialog.Actions dismissLabel="Cancel">
          <LayerDialog.Action type="submit" form={form} loading={create.pending}>
            Create project
          </LayerDialog.Action>
        </LayerDialog.Actions>
      </LayerDialog.Content>
    </LayerDialog>
  );
}
