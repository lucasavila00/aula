// The card General of the tab Settings of a project and of an organization: the name and the address. The server checks both: each
// refusal shows at its field.
import { Button, Text } from "@cloudflare/kumo";
import type { useAction } from "aula-inertia/react";
import { type FormEvent, useState } from "react";

import { type NameErrors, nameErrorsParser } from "./generated/contract.ts";
import { AddressField, NameField, typedAddress } from "./name-fields.tsx";
import { Part } from "./part.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

export function NameForm({
  strings,
  of,
  name,
  address,
  start,
  pending,
  onSave,
}: {
  readonly strings: CloudStrings;
  /** What has the name. */
  readonly of: "project" | "org";
  readonly name: string;
  readonly address: string;
  /** What is before the address in the link. */
  readonly start: string;
  readonly pending: boolean;
  readonly onSave: (
    next: { readonly name: string; readonly address: string },
    options: Parameters<ReturnType<typeof useAction>["submit"]>[1],
  ) => Promise<void>;
}) {
  /** What the person typed, or null while a field has the saved value. */
  const [typedName, setTypedName] = useState<string | null | undefined>(null);
  const [typed, setTyped] = useState<string | null | undefined>(null);
  const [nameError, setNameError] = useState<NameErrors["name"]>(null);
  const [addressError, setAddressError] = useState<NameErrors["address"]>(null);
  const [saved, setSaved] = useState(false);
  const newName = typedName ?? name;
  const newAddress = typed ?? address;
  const changed = newName.trim() !== name || newAddress !== address;

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (pending || !changed) return;
    const form = event.currentTarget;
    void onSave(
      { name: newName.trim(), address: newAddress },
      {
        preserveScroll: true,
        // The page of the old address leaves the history of the browser.
        replace: true,
        onSuccess: () => {
          setTypedName(null);
          setTyped(null);
          setSaved(true);
        },
        onError: (refused) => {
          const errors = nameErrorsParser.parse(refused);
          setNameError(errors.name);
          setAddressError(errors.address);
          const wrong = errors.name == null ? "address" : "name";
          form.querySelector<HTMLInputElement>(`input[name=${wrong}]`)?.focus();
        },
      },
    );
  };
  return (
    <Part title={strings.projectSettings.general}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <NameField
          strings={strings}
          value={newName}
          onChange={(value) => {
            setTypedName(value);
            setNameError(null);
            setSaved(false);
          }}
          error={nameError}
          readOnly={pending}
        />
        <AddressField
          strings={strings}
          of={of}
          start={start}
          note={strings.projectSettings.oldLinks}
          value={newAddress}
          onChange={(value) => {
            setTyped(typedAddress(value));
            setAddressError(null);
            setSaved(false);
          }}
          error={addressError}
          readOnly={pending}
        />
        <div className="flex items-center gap-3">
          <Button type="submit" variant="primary" disabled={!changed} loading={pending}>
            {strings.projectSettings.save}
          </Button>
          <Text variant="secondary" as="span" role="status">
            {saved && strings.projectSettings.saved}
          </Text>
        </div>
      </form>
    </Part>
  );
}
