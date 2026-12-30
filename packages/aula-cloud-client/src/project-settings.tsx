// The sections of the tab Settings of a project, one card for each: the name and the address, who can
// watch, and the archive. A section shows only to a person with its right. The new values come from the server, with the page.
import type { Capabilities } from "@beff/diy";
import { Button, LayerDialog, Select, Text } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { useAction } from "./inertia/react.tsx";
import { useId, useState } from "react";

import type { CalendarCapability, CloudInertiaCapability } from "./capabilities.ts";
import { DoneByLine } from "./done-by.tsx";
import type { ProjectHead, Right, Visibility } from "./generated/contract.ts";
import { DeleteDialog } from "./kumo/artifacts/artifacts-actions.tsx";
import { Part } from "./part.tsx";
import { projectStart } from "./name-fields.tsx";
import { NameForm } from "./name-form.tsx";
import { VISIBILITY, VISIBILITY_MEANS } from "./visibility.tsx";

/** What the dialog asks before a project named `name` gets the value. Null: it does not ask. */
const ASKS: Readonly<
  Record<Visibility, { readonly title: (name: string) => string; readonly button: string } | null | undefined>
> = {
  private: null,
  "public-unlisted": { title: (name) => `Make ${name} unlisted?`, button: "Make unlisted" },
  "public-listed": { title: (name) => `Make ${name} public?`, button: "Make public" },
};

type SectionProps = { readonly project: ProjectHead };

/** The name and the address. After a change of the address, the server sends the page to its new address. */
function General({
  capabilities,
  app,
  project: { org, address, name },
}: SectionProps & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  /** The URL of the organization: the start of the address. */
  readonly app: string;
}) {
  const { url } = usePage();
  const { pending, submit } = useAction(capabilities, "/{org}/actions/project/rename", { org });
  return (
    <NameForm
      name={name}
      address={address}
      start={projectStart(app)}
      pending={pending}
      onSave={(next, options) => submit({ address, name: next.name, newAddress: next.address, back: url }, options)}
    />
  );
}

/** Who can watch. Before more people can, a dialog asks one time, with the name of the project. */
function WhoCanWatch({
  capabilities,
  project: { org, address, name, visibility, visibilitySet },
}: SectionProps & { readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability> }) {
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
        disabled={change.pending}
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
        {VISIBILITY_MEANS[visibility]}
        {visibilitySet != null && <DoneByLine capabilities={capabilities} what="Set" by={visibilitySet} />}
      </Text>
      <LayerDialog.Alert open={asks} onOpenChange={setAsks} dismissDisabled={change.pending}>
        <LayerDialog.Content size="sm">
          <LayerDialog.Title>{ASKS[asked]?.title(name)}</LayerDialog.Title>
          <LayerDialog.Description>{VISIBILITY_MEANS[asked]}</LayerDialog.Description>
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
  project: { org, address, name },
}: SectionProps & { readonly capabilities: Capabilities<CloudInertiaCapability> }) {
  const [open, setOpen] = useState(false);
  const about = useId();
  return (
    <Part title="Archive">
      <Text variant="secondary" id={about}>
        The videos of the project stop playing, and nobody can change it.
      </Text>
      <div>
        <Button variant="secondary-destructive" aria-describedby={about} onClick={() => setOpen(true)}>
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
  rights,
  project,
}: SectionProps & {
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly app: string;
  readonly rights: readonly Right[];
}) {
  return (
    <div className="flex max-w-[720px] flex-col gap-6 upto640:gap-4">
      <General capabilities={capabilities} app={app} project={project} />
      {rights.includes("changeVisibility") && <WhoCanWatch capabilities={capabilities} project={project} />}
      {rights.includes("archiveProject") && <Archive capabilities={capabilities} project={project} />}
    </div>
  );
}
