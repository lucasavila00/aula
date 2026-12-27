// The sections of the tab Settings of a project, one card for each: the name and the address, who can
// watch, and the archive. The new values come from the server, with the page.
import type { Capabilities } from "@beff/diy";
import { Button, LayerDialog, Select, Text } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { type FormEvent, useId, useState } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import { DoneByLine } from "./done-by.tsx";
import { type ProjectHead, nameErrorsParser, type TopBarData, type Visibility } from "./generated/contract.ts";
import { DeleteDialog } from "./kumo/artifacts/artifacts-actions.tsx";
import { Part } from "./part.tsx";
import { AddressField, NameField, projectStart, typedAddress } from "./name-fields.tsx";
import { VISIBILITY } from "./visibility.ts";

/** What each value means. */
const MEANS: Readonly<Record<Visibility, string>> = {
  private: "Only people who sign in can watch.",
  "public-unlisted": "Anyone with the link can watch, with no sign-in. Nothing lists the videos.",
  "public-listed": "Anyone can find and watch the published videos, with no sign-in.",
};

/** What the dialog asks before a project named `name` gets the value. Null: it does not ask. */
const ASKS: Readonly<
  Record<Visibility, { readonly title: (name: string) => string; readonly button: string } | null | undefined>
> = {
  private: null,
  "public-unlisted": { title: (name) => `Make ${name} public?`, button: "Make public" },
  "public-listed": { title: (name) => `List ${name} for everyone?`, button: "List for everyone" },
};

/** Why the control of a section is disabled. */
const ONLY_ADMIN = "Only an admin changes this.";

type SectionProps = {
  /** The level of the signed-in person. */
  readonly level: TopBarData["level"];
  readonly project: ProjectHead;
};

/** The name and the address. The server checks both: each refusal shows at its field. After a change of the
 * address, the server sends the page to its new address. */
function General({
  capabilities,
  app,
  project: { org, address, name },
}: Omit<SectionProps, "level"> & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  /** The URL of the organization: the start of the address. */
  readonly app: string;
}) {
  const { url } = usePage();
  const rename = useAction(capabilities, "/{org}/actions/project/rename", { org });
  /** What the person typed, or null while a field has the value of the project. */
  const [typedName, setTypedName] = useState<string | null | undefined>(null);
  const [typed, setTyped] = useState<string | null | undefined>(null);
  const [nameError, setNameError] = useState<string | null | undefined>(null);
  const [addressError, setAddressError] = useState<string | null | undefined>(null);
  const [saved, setSaved] = useState(false);
  const newName = typedName ?? name;
  const newAddress = typed ?? address;
  const changed = newName.trim() !== name || newAddress !== address;

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (rename.pending || !changed) return;
    const form = event.currentTarget;
    void rename.submit(
      { address, name: newName.trim(), newAddress, back: url },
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
    <Part title="General">
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <NameField
          value={newName}
          onChange={(value) => {
            setTypedName(value);
            setNameError(null);
            setSaved(false);
          }}
          error={nameError}
          readOnly={rename.pending}
        />
        <AddressField
          start={projectStart(app)}
          note="Old links and clones continue to work."
          value={newAddress}
          onChange={(value) => {
            setTyped(typedAddress(value));
            setAddressError(null);
            setSaved(false);
          }}
          error={addressError}
          readOnly={rename.pending}
        />
        <div className="flex items-center gap-3">
          <Button type="submit" variant="primary" disabled={!changed} loading={rename.pending}>
            Save
          </Button>
          <Text variant="secondary" as="span" role="status">
            {saved && "Saved."}
          </Text>
        </div>
      </form>
    </Part>
  );
}

/** Who can watch. Before more people can, a dialog asks one time, with the name of the project. */
function WhoCanWatch({
  capabilities,
  level,
  project: { org, address, name, visibility, visibilitySet },
}: SectionProps & { readonly capabilities: Capabilities<CloudInertiaCapability> }) {
  const { url } = usePage();
  const change = useAction(capabilities, "/{org}/actions/project/visibility", { org });
  const [asks, setAsks] = useState(false);
  /** The value that the dialog asks for. It stays while the dialog closes. */
  const [asked, setAsked] = useState<Visibility>("public-unlisted");
  const about = useId();
  const set = (next: Visibility): void => {
    void change.submit(
      { address, visibility: next, back: url },
      { preserveScroll: true, preserveState: true, onSuccess: () => setAsks(false) },
    );
  };
  return (
    <Part title="Visibility">
      <Select
        aria-label="Visibility"
        aria-describedby={about}
        className="w-full"
        items={VISIBILITY}
        value={visibility}
        disabled={level !== "admin" || change.pending}
        onValueChange={(next) => {
          if (next == null || next === visibility) return;
          // From listed to unlisted, fewer people can find the videos.
          if (ASKS[next] == null || visibility === "public-listed") {
            set(next);
            return;
          }
          setAsked(next);
          setAsks(true);
        }}
      />
      <Text variant="secondary" id={about}>
        {MEANS[visibility]}
        {visibilitySet != null && <DoneByLine what="Set" by={visibilitySet} />}
        {level !== "admin" && <span className="block">{ONLY_ADMIN}</span>}
      </Text>
      <LayerDialog.Alert open={asks} onOpenChange={setAsks} dismissDisabled={change.pending}>
        <LayerDialog.Content size="sm">
          <LayerDialog.Title>{ASKS[asked]?.title(name)}</LayerDialog.Title>
          <LayerDialog.Description>{MEANS[asked]}</LayerDialog.Description>
          <LayerDialog.Body>Its drafts, its issues and its comments stay private.</LayerDialog.Body>
          <LayerDialog.Actions dismissLabel="Cancel">
            <LayerDialog.Action variant="primary" loading={change.pending} onClick={() => set(asked)}>
              {ASKS[asked]?.button}
            </LayerDialog.Action>
          </LayerDialog.Actions>
        </LayerDialog.Content>
      </LayerDialog.Alert>
    </Part>
  );
}

/** The archive. Its dialog asks for the name of the project. The server then sends the person to the home page. */
function Archive({
  capabilities,
  level,
  project: { org, address, name },
}: SectionProps & { readonly capabilities: Capabilities<CloudInertiaCapability> }) {
  const [open, setOpen] = useState(false);
  const about = useId();
  return (
    <Part title="Archive">
      <Text variant="secondary" id={about}>
        The videos of the project stop playing, and nobody can push to it.
        {level !== "admin" && <span className="block">{ONLY_ADMIN}</span>}
      </Text>
      <div>
        <Button
          variant="secondary-destructive"
          disabled={level !== "admin"}
          aria-describedby={about}
          onClick={() => setOpen(true)}
        >
          Archive project
        </Button>
      </div>
      <DeleteDialog
        open={open}
        onOpenChange={setOpen}
        repo={name}
        onDelete={() => capabilities.inertia.post("/{org}/actions/project/archive", { org }, { address })}
      />
    </Part>
  );
}

export function SettingsSections({
  capabilities,
  app,
  level,
  project,
}: SectionProps & { readonly capabilities: Capabilities<CloudInertiaCapability>; readonly app: string }) {
  return (
    <div className="flex max-w-[720px] flex-col gap-6 upto640:gap-4">
      <General capabilities={capabilities} app={app} project={project} />
      <WhoCanWatch capabilities={capabilities} level={level} project={project} />
      <Archive capabilities={capabilities} level={level} project={project} />
    </div>
  );
}
