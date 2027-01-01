// The form of the page Settings of the Install Admin Panel: one card for each group, and one Save for all of them. The server checks each
// field, and a refusal shows at its field.
import type { Capabilities } from "@beff/diy";
import { Button, InputGroup, Select, Switch, Text } from "@cloudflare/kumo";
import { useAction } from "aula-inertia/react";
import { type FormEvent, type ReactNode, useState } from "react";

import { setupsText } from "./activity-texts.ts";
import type { CloudInertiaCapability } from "./capabilities.ts";
import {
  type AgentSetup,
  type InstallSettingsErrors,
  type InstallSettingsForm as Settings,
  installSettingsErrorsParser,
  type InstallSettingsProps,
} from "./generated/contract.ts";
import { Part } from "./part.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** The settings whose field is a text. */
type Typed = { [Name in keyof Settings]: Settings[Name] extends string ? Name : never }[keyof Settings];

/** Each list of the ways to connect an agent. The web app shows them in this order. */
const SETUPS: readonly (readonly AgentSetup[])[] = [
  ["claude"],
  ["claudeTeam"],
  ["claude", "claudeTeam"],
  ["claudeTeam", "claude"],
];

/** Four fields beside each other, two on a small screen, and one on a phone. */
function Fields({ children }: { readonly children: ReactNode }) {
  return (
    <div className="grid grid-cols-4 items-start gap-x-4 gap-y-5 upto900:grid-cols-2 upto640:grid-cols-1">
      {children}
    </div>
  );
}

export function InstallSettingsForm({
  capabilities,
  strings,
  settings,
}: Pick<InstallSettingsProps, "settings"> & {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
}) {
  const save = useAction(capabilities, "/-/install-admin-panel/actions/settings/save", {});
  /** What the person changed, or null while the form has the saved settings. */
  const [changed, setChanged] = useState<Settings | null | undefined>(null);
  const [errors, setErrors] = useState<InstallSettingsErrors>({});
  const [saved, setSaved] = useState(false);
  const form = changed ?? settings;
  const { settings: labels, wrong: why, dollars, ...texts } = strings.panel;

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
        const wrong = installSettingsErrorsParser.parse(refused);
        setErrors(wrong);
        const fields = [...element.querySelectorAll<HTMLInputElement>("input[name]")];
        fields.find(({ name }) => name in wrong)?.focus();
      },
    });
  };
  /** A field with a number. `unit` is after it, when its label does not say it. */
  const field = (name: Typed, unit?: string | null | undefined): ReactNode => (
    <InputGroup
      label={labels[name]}
      className="w-full"
      {...(errors[name] == null ? {} : { error: { message: why[errors[name]], match: true } })}
    >
      <InputGroup.Input
        name={name}
        value={form[name]}
        onChange={(event) => change({ [name]: event.target.value })}
        inputMode={unit === dollars ? "decimal" : "numeric"}
        autoComplete="off"
        readOnly={save.pending}
      />
      {unit != null && <InputGroup.Addon align="end">{unit}</InputGroup.Addon>}
    </InputGroup>
  );
  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-6 upto640:gap-4">
      <Part title={texts.limitsOfPerson}>
        <Fields>
          {field("speechDollarsPerPersonPerHour", dollars)}
          {field("speechDollarsPerPersonPerDay", dollars)}
          {field("speechDollarsPerPersonPerWeek", dollars)}
          {field("speechCallsPerPersonPerHour")}
          {field("buildsPerPersonPerHour")}
          {field("gitTokensPerPersonPerHour")}
          {field("mcpToolCallsPerPersonPerHour")}
        </Fields>
      </Part>
      <Part title={texts.limitsOfProject}>
        <Fields>
          {field("maxFileMegabytes", "MB")}
          {field("maxProjectMediaMegabytes", "MB")}
        </Fields>
      </Part>
      <Part title={texts.orgs}>
        <div className="flex flex-col gap-4">
          <Switch
            label={labels.canCreateOrgs}
            checked={form.canCreateOrgs}
            disabled={save.pending}
            onCheckedChange={(canCreateOrgs) => change({ canCreateOrgs })}
          />
          <Switch
            label={labels.canAutoJoin}
            checked={form.canAutoJoin}
            disabled={save.pending}
            onCheckedChange={(canAutoJoin) => change({ canAutoJoin })}
          />
        </div>
      </Part>
      <Part title={texts.agents}>
        <Select
          label={labels.agentSetups}
          className="w-full"
          items={Object.fromEntries(SETUPS.map((setups) => [setups.join(" "), setupsText(strings, setups)]))}
          value={form.agentSetups.join(" ")}
          disabled={save.pending}
          onValueChange={(id) => {
            const agentSetups = SETUPS.find((setups) => setups.join(" ") === id);
            if (agentSetups != null) change({ agentSetups: [...agentSetups] });
          }}
          {...(errors.agentSetups == null ? {} : { error: why[errors.agentSetups] })}
        />
      </Part>
      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" disabled={changed == null} loading={save.pending}>
          {strings.projectSettings.save}
        </Button>
        <Text variant="secondary" as="span" role="status">
          {saved && strings.projectSettings.saved}
        </Text>
      </div>
    </form>
  );
}
