// The sections of the page Settings of an organization, one card for each. A person sees only those that they can use.
import type { Capabilities } from "@beff/diy";
import { Button, Combobox } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { fill } from "aula-ui/ui-catalog";
import { useState } from "react";

import { AskDialog } from "./ask-dialog.tsx";
import type { CloudInertiaCapability } from "./capabilities.ts";
import { Filled } from "./filled.tsx";
import type { PersonChoice, OrgSettingsProps, Right, SetAutoJoin } from "./generated/contract.ts";
import { orgStart } from "./name-fields.tsx";
import { NameForm } from "./name-form.tsx";
import { Part } from "./part.tsx";
import { SaveSelect } from "./save-select.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

type OrgProps = {
  /** The address of the organization. */
  readonly org: string;
};

function General({
  capabilities,
  strings,
  org,
  name,
  app,
}: OrgProps & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly name: string;
  readonly app: string;
}) {
  const { url } = usePage();
  const { pending, submit } = useAction(capabilities, "/{org}/actions/org/rename", { org });
  return (
    <NameForm
      strings={strings}
      of="org"
      name={name}
      address={org}
      start={orgStart(app)}
      pending={pending}
      onSave={(next, options) => submit({ ...next, back: url }, options)}
    />
  );
}

function EveryoneJoins({
  capabilities,
  strings,
  org,
  role,
}: OrgProps & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly role: SetAutoJoin["role"];
}) {
  const change = useAction(capabilities, "/{org}/actions/org/auto-join", { org });
  return (
    <Part title={strings.orgSettings.everyoneJoins}>
      <SaveSelect
        label={strings.orgSettings.everyoneJoins}
        items={strings.orgSettings.joins}
        value={role ?? "off"}
        pending={change.pending}
        onSave={(next) =>
          void change.submit({ role: next === "off" ? null : next }, { preserveScroll: true, preserveState: true })
        }
      />
    </Part>
  );
}

/** The transfer: the owner chooses a member, and a dialog asks one time. */
function Owner({
  capabilities,
  strings,
  org,
  name,
  members,
}: OrgProps & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly name: string;
  readonly members: readonly PersonChoice[];
}) {
  const transfer = useAction(capabilities, "/{org}/actions/org/transfer", { org });
  const [chosen, setChosen] = useState<PersonChoice | null | undefined>(null);
  const [asks, setAsks] = useState(false);
  return (
    <Part title={strings.orgSettings.transfer}>
      <Combobox
        items={members}
        value={chosen}
        onValueChange={(next: PersonChoice | null | undefined) => setChosen(next)}
        itemToStringLabel={({ email }: PersonChoice) => email}
        isItemEqualToValue={(one: PersonChoice, other: PersonChoice) => one.id === other.id}
      >
        <Combobox.TriggerInput
          aria-label={strings.orgSettings.newOwner}
          placeholder={strings.orgSettings.emailOfMember}
          className="w-full"
        />
        <Combobox.Content>
          <Combobox.Empty>{strings.orgSettings.noMember}</Combobox.Empty>
          <Combobox.List>
            {(member: PersonChoice) => (
              <Combobox.Item key={member.id} value={member}>
                {member.email}
              </Combobox.Item>
            )}
          </Combobox.List>
        </Combobox.Content>
      </Combobox>
      <div>
        <Button variant="secondary-destructive" disabled={chosen == null} onClick={() => setAsks(true)}>
          {strings.orgSettings.transferButton}
        </Button>
      </div>
      <AskDialog
        strings={strings}
        title={fill(strings.orgSettings.transferTitle, { org: name })}
        action={strings.orgSettings.transferButton}
        tone="destructive"
        pending={transfer.pending}
        open={asks}
        onOpenChange={setAsks}
        onConfirm={() => {
          if (chosen != null) void transfer.submit({ person: chosen.id });
        }}
      >
        <Filled
          text={strings.orgSettings.transferMeans}
          parts={{ email: <span className="wrap-anywhere">{chosen?.email}</span> }}
        />
      </AskDialog>
    </Part>
  );
}

/** The end of the membership of the person. */
function Leave({
  capabilities,
  strings,
  org,
  name,
}: OrgProps & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly name: string;
}) {
  const leave = useAction(capabilities, "/{org}/actions/org/leave", { org });
  const [asks, setAsks] = useState(false);
  return (
    <Part title={strings.orgSettings.leave}>
      <div>
        <Button variant="secondary-destructive" onClick={() => setAsks(true)}>
          {strings.orgSettings.leaveButton}
        </Button>
      </div>
      <AskDialog
        strings={strings}
        title={fill(strings.orgSettings.leaveTitle, { org: name })}
        action={strings.orgSettings.leaveButton}
        tone="destructive"
        pending={leave.pending}
        open={asks}
        onOpenChange={setAsks}
        onConfirm={() => void leave.submit({})}
      >
        {strings.orgSettings.leaveMeans}
      </AskDialog>
    </Part>
  );
}

export function OrgSettingsSections({
  capabilities,
  strings,
  org,
  orgName,
  app,
  rights,
  autoJoin,
  members,
}: OrgProps &
  Pick<OrgSettingsProps, "orgName" | "app" | "autoJoin" | "members"> & {
    readonly strings: CloudStrings;
    readonly capabilities: Capabilities<CloudInertiaCapability>;
    readonly rights: readonly Right[];
  }) {
  return (
    <div className="flex max-w-[720px] flex-col gap-6 upto640:gap-4">
      {rights.includes("renameOrg") && (
        <General capabilities={capabilities} strings={strings} org={org} name={orgName} app={app} />
      )}
      {autoJoin != null && (
        <EveryoneJoins capabilities={capabilities} strings={strings} org={org} role={autoJoin.role} />
      )}
      {members != null && (
        <Owner capabilities={capabilities} strings={strings} org={org} name={orgName} members={members} />
      )}
      {/* The owner cannot leave. */}
      {!rights.includes("transferOrg") && (
        <Leave capabilities={capabilities} strings={strings} org={org} name={orgName} />
      )}
    </div>
  );
}
