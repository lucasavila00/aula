// The sections of the page Settings of a person, one card for each. The language is that of the controls of the player.
import type { Capabilities } from "@beff/diy";
import type { NarrationLanguage } from "aula-contract";
import { useAction } from "aula-inertia/react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import type { PersonSettingsProps } from "./generated/contract.ts";
import { Part } from "./part.tsx";
import { SaveSelect } from "./save-select.tsx";

/** The name of each language in that language. */
const LANGUAGES: Readonly<Record<NarrationLanguage, string>> = { en: "English", "pt-BR": "Português", es: "Español" };

export function PersonSettingsSections({
  capabilities,
  language,
}: Pick<PersonSettingsProps, "language"> & { readonly capabilities: Capabilities<CloudInertiaCapability> }) {
  const change = useAction(capabilities, "/-/settings/actions/language", {});
  return (
    <div className="flex max-w-[720px] flex-col gap-6 upto640:gap-4">
      <Part title="Language">
        <SaveSelect
          label="Language"
          items={LANGUAGES}
          value={language}
          pending={change.pending}
          onSave={(next) => void change.submit({ language: next }, { preserveScroll: true, preserveState: true })}
        />
      </Part>
    </div>
  );
}
