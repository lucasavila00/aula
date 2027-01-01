// The dialogs of a name and an address: New project of the home page of an organization, and Create organization of the
// page of the organizations. A dialog asks for the name only: the address
// follows the name, and Edit opens it as a field. The server checks both: each refusal shows at its
// field. After the creation, the page of the new thing opens, with the focus on its title.
import type { Capabilities } from "@beff/diy";
import { Button } from "@cloudflare/kumo";
import { useAction } from "aula-inertia/react";
import { useRef, useState } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import { FormDialog } from "./form-dialog.tsx";
import { type NameErrors, nameErrorsParser } from "./generated/contract.ts";
import { AddressField, NameField, orgStart, projectStart, typedAddress } from "./name-fields.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** The address that a name gives. */
const addressOf = (name: string): string => typedAddress(name).replace(/-$/, "");

/** Puts the focus in a field when it opens. */
const focus = (field: HTMLInputElement | null | undefined): void => field?.focus();

type Open = { readonly open: boolean; readonly onOpenChange: (open: boolean) => void };

type Named = { readonly name: string; readonly address: string };

function NameDialog({
  strings,
  of,
  title,
  button,
  start,
  action,
  open,
  onOpenChange,
}: Open & {
  readonly strings: CloudStrings;
  /** What gets the name. */
  readonly of: "project" | "org";
  readonly title: string;
  readonly button: string;
  /** What is before the address in the link. */
  readonly start: string;
  readonly action: {
    readonly pending: boolean;
    readonly submit: (body: Named, options: Parameters<ReturnType<typeof useAction>["submit"]>[1]) => Promise<void>;
  };
}) {
  const nameField = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  /** The address that the person types, or null while it follows the name. */
  const [typed, setTyped] = useState<string | null | undefined>(null);
  const [nameError, setNameError] = useState<NameErrors["name"]>(null);
  const [addressError, setAddressError] = useState<NameErrors["address"]>(null);
  const address = typed ?? addressOf(name);

  const close = (): void => {
    setName("");
    setTyped(null);
    setNameError(null);
    setAddressError(null);
    onOpenChange(false);
  };
  const submit = (): void => {
    // The dialog is gone after a success.
    const page = nameField.current?.ownerDocument;
    const asked = addressOf(address);
    void action.submit(
      { address: asked, name: name.trim() },
      {
        onSuccess: () => page?.querySelector("h1")?.focus(),
        onError: (refused) => {
          const errors = nameErrorsParser.parse(refused);
          const noName = errors.name != null;
          setNameError(errors.name);
          // With no name there is no address yet: only the name is missing.
          if (errors.address != null && !(noName && typed == null)) {
            setAddressError(errors.address);
            setTyped(asked);
          }
          // A field that opens now takes the focus itself.
          page?.querySelector<HTMLInputElement>(noName ? "input[name=name]" : "input[name=address]")?.focus();
        },
      },
    );
  };
  return (
    <FormDialog
      strings={strings}
      title={title}
      action={button}
      pending={action.pending}
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      field={nameField}
      onSubmit={submit}
    >
      <NameField
        strings={strings}
        ref={nameField}
        value={name}
        onChange={(value) => {
          setName(value);
          setNameError(null);
        }}
        error={nameError}
        readOnly={action.pending}
      />
      {typed == null ? (
        <p className="m-0 flex items-baseline gap-2 text-[13px] leading-5 text-kumo-subtle">
          <span className="min-w-0 wrap-anywhere">
            {start}
            {address}
          </span>
          {name.trim() !== "" && (
            <Button
              variant="ghost"
              size="sm"
              aria-label={strings.names.editAddress}
              disabled={action.pending}
              onClick={() => setTyped(address)}
            >
              {strings.names.edit}
            </Button>
          )}
        </p>
      ) : (
        <AddressField
          strings={strings}
          of={of}
          ref={focus}
          start={start}
          value={address}
          onChange={(value) => {
            setTyped(typedAddress(value));
            setAddressError(null);
          }}
          error={addressError}
          readOnly={action.pending}
        />
      )}
    </FormDialog>
  );
}

export function NewProjectDialog({
  capabilities,
  strings,
  org,
  app,
  ...dialog
}: Open & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly strings: CloudStrings;
  readonly org: string;
  /** The URL of the organization. */
  readonly app: string;
}) {
  const action = useAction(capabilities, "/{org}/actions/project/create", { org });
  return (
    <NameDialog
      {...dialog}
      strings={strings}
      of="project"
      title={strings.names.newProject}
      button={strings.names.createProject}
      start={projectStart(app)}
      action={action}
    />
  );
}

export function CreateOrgDialog({
  capabilities,
  strings,
  app,
  ...dialog
}: Open & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly strings: CloudStrings;
  /** The URL of the app. */
  readonly app: string;
}) {
  const action = useAction(capabilities, "/actions/org/create", {});
  return (
    <NameDialog
      {...dialog}
      strings={strings}
      of="org"
      title={strings.names.createOrg}
      button={strings.names.createOrg}
      start={orgStart(app)}
      action={action}
    />
  );
}
