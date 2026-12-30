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

/** A fact to show: its name and its value. */
type Fact = readonly [name: string, value: string];

/** The facts to show, in two groups: those of the voice, and those of the page. The first group is not there when the page has
 * no video yet, and its provider is not there when the speech server gave none. */
export function factsOf(
  { menu }: UiStrings,
  voice: PlayerVoice | null | undefined,
  { aula, commit }: BuildFacts,
): readonly (readonly Fact[])[] {
  const ofPage: readonly Fact[] = [
    ["aula", aula],
    [menu.commit, commit],
  ];
  if (voice == null) return [ofPage];
  const provider: readonly Fact[] = voice.provider == null ? [] : [[menu.provider, voice.provider]];
  return [
    [
      [menu.narrator, voice.name],
      [menu.voice, voice.id],
      [menu.voiceVersion, voice.version],
      ...provider,
      [menu.language, voice.locale],
    ],
    ofPage,
  ];
}
