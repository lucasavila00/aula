// The dialog Rename of a project: its name and its address. The server checks both: each refusal shows at
// its field. After a change of the address, the server sends the page to its new address.
import type { Capabilities } from "@beff/diy";
import { LayerDialog } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { type FormEvent, useId, useRef, useState } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import { projectErrorsParser } from "./generated/contract.ts";
import { AddressField, NameField, typedAddress } from "./project-fields.tsx";

export function RenameProjectDialog({
  capabilities,
  app,
  address,
  name,
  open,
  onOpenChange,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  /** The origin of the app: the start of the address. */
  readonly app: string;
  readonly address: string;
  readonly name: string;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const { url } = usePage();
  const rename = useAction(capabilities, "/actions/project/rename");
  const form = useId();
  const nameField = useRef<HTMLInputElement>(null);
  /** What the person typed, or null while a field has the value of the project. */
  const [typedName, setTypedName] = useState<string | null | undefined>(null);
  const [typed, setTyped] = useState<string | null | undefined>(null);
  const [nameError, setNameError] = useState<string | null | undefined>(null);
  const [addressError, setAddressError] = useState<string | null | undefined>(null);
  const newName = typedName ?? name;
  const newAddress = typed ?? address;

  const close = (): void => {
    setTypedName(null);
    setTyped(null);
    setNameError(null);
    setAddressError(null);
    onOpenChange(false);
  };
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (rename.pending) return;
    if (newName.trim() === name && newAddress === address) {
      close();
      return;
    }
    const page = event.currentTarget.ownerDocument;
    void rename.submit(
      { address, name: newName.trim(), newAddress, back: url },
      {
        preserveScroll: true,
        onSuccess: close,
        onError: (refused) => {
          const errors = projectErrorsParser.parse(refused);
          setNameError(errors.name);
          setAddressError(errors.address);
          const wrong = errors.name == null ? "address" : "name";
          page.querySelector<HTMLInputElement>(`input[name=${wrong}]`)?.focus();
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
      dismissDisabled={rename.pending}
    >
      <LayerDialog.Content size="sm" initialFocus={nameField}>
        <LayerDialog.Title>Rename {name}</LayerDialog.Title>
        <LayerDialog.Body>
          <form id={form} noValidate onSubmit={submit} className="flex flex-col gap-4">
            <NameField
              ref={nameField}
              value={newName}
              onChange={(value) => {
                setTypedName(value);
                setNameError(null);
              }}
              error={nameError}
              readOnly={rename.pending}
            />
            <AddressField
              app={app}
              note="Old links and clones continue to work."
              value={newAddress}
              onChange={(value) => {
                setTyped(typedAddress(value));
                setAddressError(null);
              }}
              error={addressError}
              readOnly={rename.pending}
            />
          </form>
        </LayerDialog.Body>
        <LayerDialog.Actions dismissLabel="Cancel">
          <LayerDialog.Action type="submit" form={form} loading={rename.pending}>
            Rename
          </LayerDialog.Action>
        </LayerDialog.Actions>
      </LayerDialog.Content>
    </LayerDialog>
  );
}
