// The voices that a run can pick (`--voice` of the CLI, the player's settings; a project gives
// only a default, `theme.narration.narrator`): their ids, the keys of `NARRATORS`
// (#1040). The table of the files of each voice (its files, its language and its card) is `VOICES`
// of @beff/aula-narration, which has an entry for each id here. An id is `<provider>/<voice>`
// (#1071): `aula/aula` (the model aula-voice) and `phonon/<name>`. `aula/aula` is the default, and
// it always ships: it is the fallback of a page that cannot run the voice of the run.

import { NARRATORS, type Narrator } from "./narrators.ts";

export { NARRATORS, type Narrator };

/** The provider of a voice: the narrator code that runs it, and the first part of its id. */
export type Provider = "aula" | "phonon";

/** The facts of a voice (a row of `NARRATORS`): its provider, the language of its
 * speech (the group of the player's dialog of the voices), and its name, its gender and a
 * description of one line, for the player's menu (#987). */
export interface NarratorInfo {
  provider: Provider;
  language: "en-gb" | "en-us";
  name: string;
  gender: "female" | "male";
  description: string;
}

/** A voice: an id of `NARRATORS`. */
export type Voice = Narrator;

/** True when `value` is the id of a voice. */
export const isVoice = (value: unknown): value is Voice => typeof value === "string" && Object.hasOwn(NARRATORS, value);

/** The ids of the voices, in the order of `NARRATORS`: `aula/aula`, then the Phonon voices.
 * (`aula/aula` is the default of a theme with no narrator; it is not a fallback for a voice that
 * a page cannot run: such a page shows an error instead (#1315).) */
export const voices: readonly Voice[] = Object.keys(NARRATORS).filter(isVoice);

/** The narrator of `m.theme`: the voice of a run that gives none, when no part of the theme
 * gives a narrator. */
export const DEFAULT_VOICE: Voice = "aula/aula";

/** The language of the narration of a root (#1429): the `language` field of its `aula.json`.
 * Absent there, the root narrates in English (`"en-GB"`, the default). `"pt-BR"` narrates in
 * Brazilian Portuguese. The language is a fact of the root, resolved onto each video
 * (`AulaVideo.language`); it is not a theme field and no video gives it. */
export type NarrationLanguage = "en-GB" | "pt-BR";

/** The language of a root whose `aula.json` gives none. */
export const DEFAULT_LANGUAGE: NarrationLanguage = "en-GB";
