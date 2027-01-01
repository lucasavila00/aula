// The sections of the page Settings of a person, one card for each. The language is that of the controls of the player. The
// server keeps the language and the code mode, and the browser keeps the appearance (appearance.ts).
import { Switch } from "@cloudflare/kumo";
import type { Capabilities } from "@beff/diy";
import type { NarrationLanguage } from "aula-contract";
import { useAction } from "aula-inertia/react";
import { useSyncExternalStore } from "react";

import type { AppearanceChoice } from "./appearance.ts";
import type { AppearanceCapability, CloudInertiaCapability } from "./capabilities.ts";
import type { PersonSettingsProps } from "./generated/contract.ts";
import { Part } from "./part.tsx";
import { SaveSelect } from "./save-select.tsx";

/** The name of each language in that language. */
const LANGUAGES: Readonly<Record<NarrationLanguage, string>> = { en: "English", "pt-BR": "Português", es: "Español" };

const MODES: Readonly<Record<AppearanceChoice, string>> = { automatic: "Automatic", light: "Light", dark: "Dark" };

/** After a change, the page keeps its state and its place. */
const STAYS = { preserveScroll: true, preserveState: true };

export function PersonSettingsSections({
  capabilities,
  language,
  codeMode,
}: Pick<PersonSettingsProps, "language" | "codeMode"> & {
  readonly capabilities: Capabilities<AppearanceCapability | CloudInertiaCapability>;
}) {
  const ofLanguage = useAction(capabilities, "/-/settings/actions/language", {});
  const ofCodeMode = useAction(capabilities, "/-/settings/actions/code-mode", {});
  const { subscribe, choice, choose } = capabilities.appearance;
  return (
    <div className="flex max-w-[720px] flex-col gap-6 upto640:gap-4">
      <Part title="Language">
        <SaveSelect
          label="Language"
          items={LANGUAGES}
          value={language}
          pending={ofLanguage.pending}
          onSave={(next) => void ofLanguage.submit({ language: next }, STAYS)}
        />
      </Part>
      <Part title="Appearance">
        <SaveSelect
          label="Appearance"
          items={MODES}
          value={useSyncExternalStore(subscribe, choice)}
          pending={false}
          onSave={choose}
        />
      </Part>
      <Part title="Code mode">
        <Switch
          aria-label="Code mode"
          // The change shows while it saves. Not `disabled`: the switch would lose the focus of the keyboard.
          checked={ofCodeMode.pending ? !codeMode : codeMode}
          readOnly={ofCodeMode.pending}
          onCheckedChange={(next) => void ofCodeMode.submit({ codeMode: next }, STAYS)}
        />
      </Part>
    </div>
  );
}
