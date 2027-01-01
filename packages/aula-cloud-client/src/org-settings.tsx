// The sections of the page Settings of an organization, one card for each. A person sees only those that they can use.
import type { Capabilities } from "@beff/diy";
import { Button, Combobox } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { useState } from "react";

import { AskDialog } from "./ask-dialog.tsx";
import type { CloudInertiaCapability } from "./capabilities.ts";
import type { PersonChoice, OrgSettingsProps, Right, Role, SetAutoJoin } from "./generated/contract.ts";
import { orgStart } from "./name-fields.tsx";
import { NameForm } from "./name-form.tsx";
import { Part } from "./part.tsx";
import { SaveSelect } from "./save-select.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

type OrgProps = {
  /** The address of the organization. */
  readonly org: string;
};

/** The choices of the role of each person who signs in, in the order of the select. */
const JOINS = {
  off: "Off",
  reader: "As Reader",
  writer: "As Writer",
  admin: "As Admin",
} as const satisfies Partial<Record<Role | "off", string>>;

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
  org,
  role,
}: OrgProps & { readonly capabilities: Capabilities<CloudInertiaCapability>; readonly role: SetAutoJoin["role"] }) {
  const change = useAction(capabilities, "/{org}/actions/org/auto-join", { org });
  return (
    <Part title="Everyone who signs in joins">
      <SaveSelect
        label="Everyone who signs in joins"
        items={JOINS}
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
    <Part title="Transfer the organization">
      <Combobox
        items={members}
        value={chosen}
        onValueChange={(next: PersonChoice | null | undefined) => setChosen(next)}
        itemToStringLabel={({ email }: PersonChoice) => email}
        isItemEqualToValue={(one: PersonChoice, other: PersonChoice) => one.id === other.id}
      >
        <Combobox.TriggerInput aria-label="New owner" placeholder="Email of a member" className="w-full" />
        <Combobox.Content>
          <Combobox.Empty>No member found</Combobox.Empty>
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
          Transfer
        </Button>
      </div>
      <AskDialog
        strings={strings}
        title={`Transfer ${name}?`}
        action="Transfer"
        tone="destructive"
        pending={transfer.pending}
        open={asks}
        onOpenChange={setAsks}
        onConfirm={() => {
          if (chosen != null) void transfer.submit({ person: chosen.id });
        }}
      >
        <span className="wrap-anywhere">{chosen?.email}</span> becomes the owner, and you become an admin. Only the new
        owner can transfer it back.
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
    <Part title="Leave the organization">
      <div>
        <Button variant="secondary-destructive" onClick={() => setAsks(true)}>
          Leave
        </Button>
      </div>
      <AskDialog
        strings={strings}
        title={`Leave ${name}?`}
        action="Leave"
        tone="destructive"
        pending={leave.pending}
        open={asks}
        onOpenChange={setAsks}
        onConfirm={() => void leave.submit({})}
      >
        Only an organization admin can bring you back.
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
      {autoJoin != null && <EveryoneJoins capabilities={capabilities} org={org} role={autoJoin.role} />}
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
