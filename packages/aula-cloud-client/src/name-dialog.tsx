// The dialogs of a name and an address: New project of the home page of an organization, Create organization of the
// page of the organizations, and Rename organization. A new thing asks for the name only: its address
// follows the name, and Edit opens it as a field. The server checks both: each refusal shows at its
// field. After the creation, the page of the new thing opens, with the focus on its title.
import type { Capabilities } from "@beff/diy";
import { Button, LayerDialog } from "@cloudflare/kumo";
import { useAction } from "aula-inertia/react";
import { type FormEvent, useId, useRef, useState } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import { nameErrorsParser } from "./generated/contract.ts";
import { AddressField, NameField, orgStart, projectStart, typedAddress } from "./name-fields.tsx";

/** The address that a name gives. */
const addressOf = (name: string): string => typedAddress(name).replace(/-$/, "");

/** Puts the focus in a field when it opens. */
const focus = (field: HTMLInputElement | null | undefined): void => field?.focus();

type Open = { readonly open: boolean; readonly onOpenChange: (open: boolean) => void };

/** The name and the address that a thing has. */
type Named = { readonly name: string; readonly address: string };

function NameDialog({
  title,
  button,
  start,
  now,
  note,
  action,
  open,
  onOpenChange,
}: Open & {
  readonly title: string;
  readonly button: string;
  /** What is before the address in the link. */
  readonly start: string;
  /** Null for a new thing. */
  readonly now?: Named | null | undefined;
  readonly note?: string | null | undefined;
  readonly action: {
    readonly pending: boolean;
    readonly submit: (body: Named, options: Parameters<ReturnType<typeof useAction>["submit"]>[1]) => Promise<void>;
  };
}) {
  const form = useId();
  const nameField = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(now?.name ?? "");
  /** The address that the person types, or null while it follows the name. */
  const [typed, setTyped] = useState<string | null | undefined>(now?.address);
  const [nameError, setNameError] = useState<string | null | undefined>(null);
  const [addressError, setAddressError] = useState<string | null | undefined>(null);
  const address = typed ?? addressOf(name);

  const close = (): void => {
    setName(now?.name ?? "");
    setTyped(now?.address);
    setNameError(null);
    setAddressError(null);
    onOpenChange(false);
  };
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (action.pending) return;
    const page = event.currentTarget.ownerDocument;
    const asked = addressOf(address);
    void action.submit(
      { address: asked, name: name.trim() },
      {
        onSuccess: () => page.querySelector("h1")?.focus(),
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
      dismissDisabled={action.pending}
    >
      <LayerDialog.Content size="sm" initialFocus={nameField}>
        <LayerDialog.Title>{title}</LayerDialog.Title>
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
                    aria-label="Edit the address"
                    disabled={action.pending}
                    onClick={() => setTyped(address)}
                  >
                    Edit
                  </Button>
                )}
              </p>
            ) : (
              <AddressField
                ref={now == null ? focus : null}
                start={start}
                note={note}
                value={address}
                onChange={(value) => {
                  setTyped(typedAddress(value));
                  setAddressError(null);
                }}
                error={addressError}
                readOnly={action.pending}
              />
            )}
          </form>
        </LayerDialog.Body>
        <LayerDialog.Actions dismissLabel="Cancel">
          <LayerDialog.Action type="submit" form={form} loading={action.pending}>
            {button}
          </LayerDialog.Action>
        </LayerDialog.Actions>
      </LayerDialog.Content>
    </LayerDialog>
  );
}

export function NewProjectDialog({
  capabilities,
  org,
  app,
  ...dialog
}: Open & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  /** The URL of the organization. */
  readonly app: string;
}) {
  const action = useAction(capabilities, "/{org}/actions/project/create", { org });
  return (
    <NameDialog {...dialog} title="New project" button="Create project" start={projectStart(app)} action={action} />
  );
}

export function CreateOrgDialog({
  capabilities,
  app,
  ...dialog
}: Open & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  /** The URL of the app. */
  readonly app: string;
}) {
  const action = useAction(capabilities, "/actions/org/create", {});
  return (
    <NameDialog
      {...dialog}
      title="Create organization"
      button="Create organization"
      start={orgStart(app)}
      action={action}
    />
  );
}

export function RenameOrgDialog({
  capabilities,
  org,
  name,
  app,
  back,
  ...dialog
}: Open & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly name: string;
  /** The URL of the organization. */
  readonly app: string;
  /** The page to show again. */
  readonly back: string;
}) {
  const { pending, submit } = useAction(capabilities, "/{org}/actions/org/rename", { org });
  return (
    <NameDialog
      {...dialog}
      title="Rename organization"
      button="Save"
      start={orgStart(app.slice(0, -org.length - 1))}
      now={{ name, address: org }}
      note="Old links and clones continue to work."
      // The page of the old address leaves the history of the browser.
      action={{ pending, submit: (body, options) => submit({ ...body, back }, { ...options, replace: true }) }}
    />
  );
}
