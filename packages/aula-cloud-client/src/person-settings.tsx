// The page Settings of a person, one card for each setting. The language is that of the web app and of the controls of the player.
// The server keeps the language and the code mode, and the browser keeps the appearance (appearance.ts).
import { Switch } from "@cloudflare/kumo";
import type { Capabilities } from "@beff/diy";
import { useAction } from "aula-inertia/react";
import { PageHeader } from "aula-ui/page-header";
import { useSyncExternalStore } from "react";

import type { AppearanceCapability, CloudInertiaCapability, CloudShellCapability } from "./capabilities.ts";
import type { PersonSettingsProps } from "./generated/contract.ts";
import { Part } from "./part.tsx";
import { SaveSelect } from "./save-select.tsx";
import { Shell } from "./shell.tsx";
import { CLOUD_CATALOGS, cloudStrings, type CloudStrings } from "./ui-catalog/index.ts";

/** After a change, the page keeps its state and its place. */
const STAYS = { preserveScroll: true, preserveState: true };

function PersonSettingsSections({
  capabilities,
  strings: { settings: strings },
  language,
  codeMode,
}: Pick<PersonSettingsProps, "language" | "codeMode"> & {
  readonly capabilities: Capabilities<AppearanceCapability | CloudInertiaCapability>;
  readonly strings: CloudStrings;
}) {
  const ofLanguage = useAction(capabilities, "/-/settings/actions/language", {});
  const ofCodeMode = useAction(capabilities, "/-/settings/actions/code-mode", {});
  const { subscribe, choice, choose } = capabilities.appearance;
  return (
    <div className="flex max-w-[720px] flex-col gap-6 upto640:gap-4">
      <Part title={strings.language}>
        <SaveSelect
          label={strings.language}
          items={{
            en: CLOUD_CATALOGS.en.languageName,
            "pt-BR": CLOUD_CATALOGS["pt-BR"].languageName,
            es: CLOUD_CATALOGS.es.languageName,
          }}
          value={language}
          pending={ofLanguage.pending}
          onSave={(next) => void ofLanguage.submit({ language: next }, STAYS)}
        />
      </Part>
      <Part title={strings.appearance}>
        <SaveSelect
          label={strings.appearance}
          items={strings.modes}
          value={useSyncExternalStore(subscribe, choice)}
          pending={false}
          onSave={choose}
        />
      </Part>
      <Part title={strings.codeMode}>
        <Switch
          aria-label={strings.codeMode}
          // The change shows while it saves. Not `disabled`: the switch would lose the focus of the keyboard.
          checked={ofCodeMode.pending ? !codeMode : codeMode}
          readOnly={ofCodeMode.pending}
          onCheckedChange={(next) => void ofCodeMode.submit({ codeMode: next }, STAYS)}
        />
      </Part>
    </div>
  );
}

/** The page Settings of a person. */
export function PersonSettings({
  capabilities,
  bar,
  head,
  language,
  codeMode,
}: PersonSettingsProps & { readonly capabilities: Capabilities<CloudShellCapability | AppearanceCapability> }) {
  const strings = cloudStrings(bar.language);
  return (
    <Shell capabilities={capabilities} bar={bar} head={head} title={strings.settings.title}>
      <PageHeader title={strings.settings.title} />
      <PersonSettingsSections capabilities={capabilities} strings={strings} language={language} codeMode={codeMode} />
    </Shell>
  );
}
