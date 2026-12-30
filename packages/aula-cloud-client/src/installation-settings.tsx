// The form of the page Settings of the admin panel: one card for each group, and one Save for all of them. The server checks each
// field, and a refusal shows at its field.
import type { Capabilities } from "@beff/diy";
import { Button, InputGroup, Select, Switch, Text } from "@cloudflare/kumo";
import { useAction } from "aula-inertia/react";
import { type FormEvent, type ReactNode, useState } from "react";

import { SETUPS as AGENTS } from "./agent-steps.tsx";
import type { CloudInertiaCapability } from "./capabilities.ts";
import {
  type AgentSetup,
  INSTALLATION_SETTING_LABELS as LABELS,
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

/** Four fields beside each other, two on a small screen, and one on a phone. */
function Fields({ children }: { readonly children: ReactNode }) {
  return (
    <div className="grid grid-cols-4 items-start gap-x-4 gap-y-5 upto900:grid-cols-2 upto640:grid-cols-1">
      {children}
    </div>
  );
}

export function InstallationSettingsForm({
  capabilities,
  settings,
  orgs,
}: Pick<InstallationSettingsProps, "settings" | "orgs"> & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
}) {
  const save = useAction(capabilities, "/-/admin/actions/settings/save", {});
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
  /** A field with a number. `unit` is after it, when its label does not say it. */
  const field = (name: Typed, unit?: string | null | undefined): ReactNode => (
    <InputGroup
      label={LABELS[name]}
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
      {unit != null && <InputGroup.Addon align="end">{unit}</InputGroup.Addon>}
    </InputGroup>
  );
  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-6 upto640:gap-4">
      <Part title="Limits of each person">
        <Fields>
          {field("speechDollarsPerPersonPerHour", DOLLARS)}
          {field("speechDollarsPerPersonPerDay", DOLLARS)}
          {field("speechDollarsPerPersonPerWeek", DOLLARS)}
          {field("speechCallsPerPersonPerHour")}
          {field("buildsPerPersonPerHour")}
          {field("gitTokensPerPersonPerHour")}
          {field("mcpToolCallsPerPersonPerHour")}
        </Fields>
      </Part>
      <Part title="Limits of a project">
        <Fields>
          {field("maxFileMegabytes", "MB")}
          {field("maxProjectMediaMegabytes", "MB")}
        </Fields>
      </Part>
      <Part title="Organizations">
        <div className="flex flex-col gap-6">
          <Switch
            label={LABELS.canCreateOrgs}
            checked={form.canCreateOrgs}
            disabled={save.pending}
            onCheckedChange={(canCreateOrgs) => change({ canCreateOrgs })}
          />
          <Select
            label={LABELS.autoJoinOrg}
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
        </div>
      </Part>
      <Part title="Agents">
        <Select
          label={LABELS.agentSetups}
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
