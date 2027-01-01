// The sections of the tab Settings of a project, one card for each: the name and the address, who can
// watch, the copies (copies.tsx), and the archive. A section shows only to a person with its right. The new values come from the server, with the page.
import type { Capabilities } from "@beff/diy";
import { Button, Text } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { fill } from "aula-ui/ui-catalog";
import { useId, useState } from "react";

import { AskDialog } from "./ask-dialog.tsx";
import type { CalendarCapability, CloudInertiaCapability } from "./capabilities.ts";
import { Copies } from "./copies.tsx";
import { DoneByLine } from "./done-by.tsx";
import type { ProjectCopy, ProjectHead, Right, Visibility } from "./generated/contract.ts";
import { DeleteDialog } from "./kumo/artifacts/artifacts-actions.tsx";
import { LabelsContext } from "./kumo/artifacts/artifacts-labels.tsx";
import { kumoLabels } from "./kumo-labels.ts";
import { Part } from "./part.tsx";
import { projectStart } from "./name-fields.tsx";
import { NameForm } from "./name-form.tsx";
import { SaveSelect } from "./save-select.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** The text of what the dialog asks before a project gets the value. Null: it does not ask. */
const ASKS = {
  private: null,
  "public-unlisted": "makeUnlisted",
  "public-listed": "makePublic",
} as const satisfies Record<Visibility, keyof CloudStrings["projectSettings"] | null | undefined>;

type SectionProps = { readonly project: ProjectHead };

/** The name and the address. After a change of the address, the server sends the page to its new address. */
function General({
  capabilities,
  strings,
  app,
  project: { org, address, name },
}: SectionProps & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  /** The URL of the organization: the start of the address. */
  readonly app: string;
}) {
  const { url } = usePage();
  const { pending, submit } = useAction(capabilities, "/{org}/actions/project/rename", { org });
  return (
    <NameForm
      strings={strings}
      of="project"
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
  strings,
  project: { org, address, name, visibility, visibilitySet },
}: SectionProps & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
}) {
  const { url } = usePage();
  const change = useAction(capabilities, "/{org}/actions/project/visibility", { org });
  const [asks, setAsks] = useState(false);
  /** The value that the dialog asks for. It stays while the dialog closes. */
  const [asked, setAsked] = useState<Visibility>("public-unlisted");
  const ask = ASKS[asked];
  const question = ask == null ? null : strings.projectSettings[ask];
  const about = useId();
  const set = (next: Visibility): void => {
    void change.submit(
      { address, visibility: next, back: url },
      { preserveScroll: true, preserveState: true, onSuccess: () => setAsks(false) },
    );
  };
  return (
    <Part title={strings.projectSettings.visibility}>
      <SaveSelect
        label={strings.projectSettings.visibility}
        describedBy={about}
        items={strings.badges.visibility}
        value={visibility}
        pending={change.pending}
        onSave={(next) => {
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
        {strings.visibilityMeans[visibility]}
        {visibilitySet != null && (
          <DoneByLine capabilities={capabilities} strings={strings} what="set" by={visibilitySet} />
        )}
      </Text>
      {question != null && (
        <AskDialog
          strings={strings}
          title={fill(question.title, { name })}
          action={question.button}
          tone="primary"
          pending={change.pending}
          open={asks}
          onOpenChange={setAsks}
          onConfirm={() => set(asked)}
        >
          {fill(strings.projectSettings.staysPrivate, { means: strings.visibilityMeans[asked] })}
        </AskDialog>
      )}
    </Part>
  );
}

/** The archive. Its dialog asks for the name of the project. The server then sends the person to the home page. */
function Archive({
  capabilities,
  strings,
  project: { org, address, name },
}: SectionProps & { readonly strings: CloudStrings; readonly capabilities: Capabilities<CloudInertiaCapability> }) {
  const [open, setOpen] = useState(false);
  const about = useId();
  return (
    <Part title={strings.projectSettings.archive}>
      <Text variant="secondary" id={about}>
        {strings.projectSettings.archiveMeans}
      </Text>
      <div>
        <Button variant="secondary-destructive" aria-describedby={about} onClick={() => setOpen(true)}>
          {strings.projectSettings.archiveProject}
        </Button>
      </div>
      <LabelsContext.Provider value={kumoLabels(strings)}>
        <DeleteDialog
          open={open}
          onOpenChange={setOpen}
          repo={name}
          onDelete={() => capabilities.inertia.post("/{org}/actions/project/archive", { org }, { address })}
        />
      </LabelsContext.Provider>
    </Part>
  );
}

export function SettingsSections({
  capabilities,
  strings,
  app,
  rights,
  project,
  copies,
}: SectionProps & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly app: string;
  readonly rights: readonly Right[];
  /** Null: the person cannot change them. */
  readonly copies: readonly ProjectCopy[] | null | undefined;
}) {
  return (
    <div className="flex max-w-[720px] flex-col gap-6 upto640:gap-4">
      <General capabilities={capabilities} strings={strings} app={app} project={project} />
      {rights.includes("changeVisibility") && (
        <WhoCanWatch capabilities={capabilities} strings={strings} project={project} />
      )}
      {copies != null && <Copies capabilities={capabilities} strings={strings} project={project} copies={copies} />}
      {rights.includes("archiveProject") && <Archive capabilities={capabilities} strings={strings} project={project} />}
    </div>
  );
}
