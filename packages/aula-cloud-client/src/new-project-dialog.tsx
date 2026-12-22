// The dialog New project of the home page. It asks for the name only. The address of the project
// follows the name, and Edit opens it as a field. The server checks both: each refusal shows at its
// field. After the creation, the page of the project opens, with the focus on its title.
import type { Capabilities } from "@beff/diy";
import { Input, LayerDialog } from "@cloudflare/kumo";
import { cloudApp } from "aula-cloud-core";
import { useAction } from "aula-inertia/react";
import { type FormEvent, useId, useRef, useState } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";

/** The id while a person types it: lowercase letters and digits with no accent, joined by `-`. */
const typedId = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-/, "")
    .slice(0, 63);

/** The id that a name gives. */
const idOf = (name: string): string => typedId(name).replace(/-$/, "");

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
  /** The id that the person types, or null while it follows the name. */
  const [typed, setTyped] = useState<string | null | undefined>(null);
  const [nameError, setNameError] = useState<string | null | undefined>(null);
  const [idError, setIdError] = useState<string | null | undefined>(null);
  const id = typed ?? idOf(name);
  // The address as the app shows it: with no `https://`.
  const start = `${new URL(app).host}${cloudApp.href({ to: "/projects/{repository}", params: { repository: "" } })}`;

  const close = (): void => {
    setName("");
    setTyped(null);
    setNameError(null);
    setIdError(null);
    onOpenChange(false);
  };
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (create.pending) return;
    const page = event.currentTarget.ownerDocument;
    const repository = idOf(id);
    void create.submit(
      { repository, name: name.trim() },
      {
        onSuccess: () => page.querySelector("h1")?.focus(),
        onError: (refused) => {
          const noName = refused["name"] != null;
          setNameError(refused["name"]);
          // With no name there is no address yet: only the name is missing.
          if (refused["id"] != null && !(noName && typed == null)) {
            setIdError(refused["id"]);
            setTyped(repository);
          }
          // A field that opens now takes the focus itself.
          page.querySelector<HTMLInputElement>(noName ? "input[name=name]" : "input[name=address]")?.focus();
        },
      },
    );
  };
  const rule = (
    <span className="wrap-anywhere">
      {start}
      <b className="font-semibold text-kumo-default">{id}</b>
      <br />
      The address never changes later.
    </span>
  );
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
            <Input
              ref={nameField}
              name="name"
              label="Name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setNameError(null);
              }}
              readOnly={create.pending}
              autoComplete="off"
              className="w-full"
              {...(nameError == null ? {} : { error: nameError })}
            />
            {typed == null ? (
              <p className="m-0 flex items-baseline gap-2 text-[13px] leading-5 text-kumo-subtle">
                <span className="min-w-0 wrap-anywhere">
                  {start}
                  {id}
                </span>
                {name.trim() !== "" && (
                  <button
                    type="button"
                    className="cursor-pointer border-0 bg-transparent p-0 font-medium text-accent hover:underline"
                    aria-label="Edit the address"
                    disabled={create.pending}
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
                  name="address"
                  label="Address"
                  description={rule}
                  value={id}
                  onChange={(event) => {
                    setTyped(typedId(event.target.value));
                    setIdError(null);
                  }}
                  readOnly={create.pending}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  className="w-full"
                  {...(idError == null ? {} : { error: idError })}
                />
                {/* Kumo shows the error in the place of the description. */}
                {idError != null && <p className="m-0 text-[13px] leading-5 text-kumo-subtle">{rule}</p>}
              </div>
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
