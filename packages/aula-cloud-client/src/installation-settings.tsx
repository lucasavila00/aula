// The form of the tab Settings of the installation: one card for each group, and one Save for all of them. The server checks each
// field, and a refusal shows at its field.
import type { Capabilities } from "@beff/diy";
import { Button, InputGroup, Select, Switch, Text } from "@cloudflare/kumo";
import { useAction } from "aula-inertia/react";
import { type FormEvent, type ReactNode, useState } from "react";

import { SETUPS as AGENTS } from "./agent-steps.tsx";
import type { CloudInertiaCapability } from "./capabilities.ts";
import {
  type AgentSetup,
  type InstallationSettingsErrors,
  type InstallationSettingsForm as Settings,
  installationSettingsErrorsParser,
  type InstallationSettingsProps,
} from "./generated/contract.ts";
import { Part } from "./part.tsx";

/** The settings whose field is a text. */
type Typed = { [Name in keyof Settings]: Settings[Name] extends string ? Name : never }[keyof Settings];

/** The id of the choice of no organization. That of an organization is a UUID. */
const NO_ORG = "none";

/** The unit of a cost. */
const DOLLARS = "US dollars";

/** Each list of the ways to connect an agent. The web app shows them in this order. */
const SETUPS: readonly (readonly AgentSetup[])[] = [
  ["claude"],
  ["claudeTeam"],
  ["claude", "claudeTeam"],
  ["claudeTeam", "claude"],
];
const SETUP_ITEMS = Object.fromEntries(
  SETUPS.map((setups) => [setups.join(" "), setups.map((setup) => AGENTS[setup].name).join(", then ")]),
);

/** Fields beside each other: as many as `className` says, and one on a phone. */
function Fields({ className, children }: { readonly className: string; readonly children: ReactNode }) {
  return <div className={`grid items-start gap-4 upto640:grid-cols-1 ${className}`}>{children}</div>;
}

export function InstallationSettingsForm({
  capabilities,
  settings,
  orgs,
}: Pick<InstallationSettingsProps, "settings" | "orgs"> & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
}) {
  const save = useAction(capabilities, "/-/actions/settings/save", {});
  /** What the person changed, or null while the form has the saved settings. */
  const [changed, setChanged] = useState<Settings | null | undefined>(null);
  const [errors, setErrors] = useState<InstallationSettingsErrors>({});
  const [saved, setSaved] = useState(false);
  const form = changed ?? settings;

  const change = (part: Partial<Settings>): void => {
    setChanged({ ...form, ...part });
    setErrors(Object.fromEntries(Object.entries(errors).filter(([name]) => !(name in part))));
    setSaved(false);
  };
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (save.pending || changed == null) return;
    const element = event.currentTarget;
    void save.submit(changed, {
      preserveScroll: true,
      onSuccess: () => {
        setChanged(null);
        setSaved(true);
      },
      onError: (refused) => {
        const wrong = installationSettingsErrorsParser.parse(refused);
        setErrors(wrong);
        const fields = [...element.querySelectorAll<HTMLInputElement>("input[name]")];
        fields.find(({ name }) => name in wrong)?.focus();
      },
    });
  };
  /** A field with a number. `unit` is after it. */
  const field = (name: Typed, label: string, unit: string): ReactNode => (
    <InputGroup
      label={label}
      className="w-full"
      {...(errors[name] == null ? {} : { error: { message: errors[name], match: true } })}
    >
      <InputGroup.Input
        name={name}
        value={form[name]}
        onChange={(event) => change({ [name]: event.target.value })}
        inputMode={unit === DOLLARS ? "decimal" : "numeric"}
        autoComplete="off"
        readOnly={save.pending}
      />
      <InputGroup.Addon align="end">{unit}</InputGroup.Addon>
    </InputGroup>
  );
  return (
    <form noValidate onSubmit={submit} className="flex max-w-[720px] flex-col gap-6 upto640:gap-4">
      <Part title="Speech of each person">
        <Fields className="grid-cols-3">
          {field("speechDollarsPerPersonPerHour", "Cost in one hour", DOLLARS)}
          {field("speechDollarsPerPersonPerDay", "Cost in one day", DOLLARS)}
          {field("speechDollarsPerPersonPerWeek", "Cost in one week", DOLLARS)}
        </Fields>
        <Fields className="grid-cols-3">{field("speechCallsPerPersonPerHour", "Sentences", "per hour")}</Fields>
      </Part>
      <Part title="Builds and git">
        <Fields className="grid-cols-3">
          {field("buildsPerPersonPerHour", "Builds of a person", "per hour")}
          {field("gitTokensPerPersonPerHour", "Git tokens of a person", "per hour")}
          {field("mcpToolCallsPerPersonPerHour", "Tool calls of a person", "per hour")}
        </Fields>
        <Fields className="grid-cols-3">
          {field("maxFileMegabytes", "Largest file in a push", "MB")}
          {field("maxProjectMediaMegabytes", "Media of a project", "MB")}
        </Fields>
      </Part>
      <Part title="Organizations">
        <Switch
          label="People can make organizations"
          checked={form.canCreateOrgs}
          disabled={save.pending}
          onCheckedChange={(canCreateOrgs) => change({ canCreateOrgs })}
        />
        <Select
          label="New people join"
          className="w-full"
          items={{
            [NO_ORG]: "No organization",
            ...Object.fromEntries(orgs.map(({ id, name, address }) => [id, `${name} (${address})`])),
          }}
          value={form.autoJoinOrg ?? NO_ORG}
          disabled={save.pending}
          onValueChange={(id) => change({ autoJoinOrg: id === NO_ORG ? null : id })}
          {...(errors.autoJoinOrg == null ? {} : { error: errors.autoJoinOrg })}
        />
      </Part>
      <Part title="Agents">
        <Select
          label="Ways to connect"
          className="w-full"
          items={SETUP_ITEMS}
          value={form.agentSetups.join(" ")}
          disabled={save.pending}
          onValueChange={(id) => {
            const agentSetups = SETUPS.find((setups) => setups.join(" ") === id);
            if (agentSetups != null) change({ agentSetups: [...agentSetups] });
          }}
          {...(errors.agentSetups == null ? {} : { error: errors.agentSetups })}
        />
      </Part>
      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" disabled={changed == null} loading={save.pending}>
          Save
        </Button>
        <Text variant="secondary" as="span" role="status">
          {saved && "Saved."}
        </Text>
      </div>
    </form>
  );
}
