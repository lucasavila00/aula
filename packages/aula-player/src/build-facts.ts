// The facts of Info and of the bug report: the voice that is selected now, and what made this page. vite.ts writes the
// values of the page in the code. Those of the voice are in the video: the build kept them.

import type { PlayerVoice } from "aula-engine/contract";

import type { UiStrings } from "./ui-catalog/index.ts";

/** The versions and the commit of the player. */
export interface BuildFacts {
  /** The version of aula. */
  aula: string;
  /** The full hash of the git commit. */
  commit: string;
}

/** The facts of this player. A test has no build, so its values are empty. */
export const BUILD_FACTS: BuildFacts = {
  aula: String(import.meta.env["AULA_VERSION"] ?? ""),
  commit: String(import.meta.env["AULA_COMMIT"] ?? ""),
};

/** The facts to show, in order: a name and a value. The facts of the voice are not there when the page has no video yet, and
 * the provider is not there when the speech server gave none. */
export function factsOf(
  { menu }: UiStrings,
  voice: PlayerVoice | null | undefined,
  { aula, commit }: BuildFacts,
): readonly (readonly [string, string])[] {
  const ofVoice =
    voice == null
      ? []
      : ([
          [menu.narrator, voice.name],
          [menu.voice, voice.id],
          [menu.voiceVersion, voice.version],
          ...(voice.provider == null ? [] : ([[menu.provider, voice.provider]] as const)),
          [menu.language, voice.locale],
        ] as const);
  return [...ofVoice, ["aula", aula], [menu.commit, commit]];
}
