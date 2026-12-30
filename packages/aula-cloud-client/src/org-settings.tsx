// The sections of the page Settings of an organization, one card for each. The server gives each section only to a person who can
// change it.
import type { Capabilities } from "@beff/diy";
import { Button, Combobox, LayerDialog, Select } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { useAction } from "aula-inertia/react";
import { useState } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import type { OrgMember, OrgSettingsProps, Role, SetAutoJoin } from "./generated/contract.ts";
import { orgStart } from "./name-fields.tsx";
import { NameForm } from "./name-form.tsx";
import { Part } from "./part.tsx";

type OrgProps = {
  /** The address of the organization. */
  readonly org: string;
};

/** The choices of the role of each person who signs in, in the order of the select. */
const JOINS: readonly { readonly value: Role | null | undefined; readonly label: string }[] = [
  { value: null, label: "Off" },
  { value: "reader", label: "As Reader" },
  { value: "writer", label: "As Writer" },
  { value: "admin", label: "As Admin" },
];

function General({
  capabilities,
  org,
  name,
  app,
}: OrgProps & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly name: string;
  readonly app: string;
}) {
  const { url } = usePage();
  const { pending, submit } = useAction(capabilities, "/{org}/actions/org/rename", { org });
  return (
    <NameForm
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
      <Select
        aria-label="Everyone who signs in joins"
        className="w-full"
        items={JOINS}
        value={role}
        disabled={change.pending}
        onValueChange={(next) => {
          if (next !== role) void change.submit({ role: next }, { preserveScroll: true, preserveState: true });
        }}
      />
    </Part>
  );
}

/** The transfer: the owner chooses a member, and a dialog asks one time. */
function Owner({
  capabilities,
  org,
  name,
  members,
}: OrgProps & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly name: string;
  readonly members: readonly OrgMember[];
}) {
  const transfer = useAction(capabilities, "/{org}/actions/org/transfer", { org });
  const [chosen, setChosen] = useState<OrgMember | null | undefined>(null);
  const [asks, setAsks] = useState(false);
  return (
    <Part title="Transfer the organization">
      <Combobox
        items={members}
        value={chosen}
        onValueChange={(next: OrgMember | null | undefined) => setChosen(next)}
        itemToStringLabel={({ email }: OrgMember) => email}
        isItemEqualToValue={(one: OrgMember, other: OrgMember) => one.id === other.id}
      >
        <Combobox.TriggerInput aria-label="New owner" placeholder="Email of a member" className="w-full" />
        <Combobox.Content>
          <Combobox.Empty>No member found</Combobox.Empty>
          <Combobox.List>
            {(member: OrgMember) => (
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
      <LayerDialog.Alert open={asks} onOpenChange={setAsks} dismissDisabled={transfer.pending}>
        <LayerDialog.Content size="sm">
          <LayerDialog.Title>Transfer {name}?</LayerDialog.Title>
          <LayerDialog.Description>
            <span className="wrap-anywhere">{chosen?.email}</span> becomes the owner, and you become an admin.
          </LayerDialog.Description>
          <LayerDialog.Body>Only the new owner can transfer it back.</LayerDialog.Body>
          <LayerDialog.Actions dismissLabel="Cancel">
            <LayerDialog.Action
              variant="destructive"
              loading={transfer.pending}
              onClick={() => {
                if (chosen != null) void transfer.submit({ person: chosen.id });
              }}
            >
              Transfer
            </LayerDialog.Action>
          </LayerDialog.Actions>
        </LayerDialog.Content>
      </LayerDialog.Alert>
    </Part>
  );
}

export function OrgSettingsSections({
  capabilities,
  org,
  orgName,
  app,
  rename,
  autoJoin,
  members,
}: OrgProps &
  Pick<OrgSettingsProps, "orgName" | "app" | "autoJoin" | "members"> & {
    readonly capabilities: Capabilities<CloudInertiaCapability>;
    /** Whether the person can change the name and the address. */
    readonly rename: boolean;
  }) {
  return (
    <div className="flex max-w-[720px] flex-col gap-6 upto640:gap-4">
      {rename && <General capabilities={capabilities} org={org} name={orgName} app={app} />}
      {autoJoin != null && <EveryoneJoins capabilities={capabilities} org={org} role={autoJoin.role} />}
      {members != null && <Owner capabilities={capabilities} org={org} name={orgName} members={members} />}
    </div>
  );
}
