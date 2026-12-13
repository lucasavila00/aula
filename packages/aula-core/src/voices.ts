// The voices that a run can pick (`--voice` of the CLI, the player's settings; a project gives
// only a default, `theme.narration.narrator`): their ids, the keys of `NARRATORS`
// (#1040). The table of the files of each voice (its files, its language and its card) is `VOICES`
// of @beff/aula-narration, which has an entry for each id here. An id is `<provider>/<voice>`
// (#1071): `aula/aula` (the model aula-voice) and `phonon/<name>`. `aula/aula` is the default, and
// it always ships: it is the fallback of a page that cannot run the voice of the run.

import { NARRATORS, type Narrator } from "./narrators.ts";

/** The provider of a voice: the narrator code that runs it, and the first part of its id. */
export type Provider = "aula" | "phonon";

/** The facts of a voice (a row of `NARRATORS`): its provider, the language of its
 * speech (the group of the player's dialog of the voices), its name, its gender and a
 * description of one line, for the player's menu (#987), and the license of its model: a
 * `CC-BY-NC-4.0` voice (Phonon 40M, #1438) is non-commercial, and a video that it speaks shows
 * `VOICE_NOTICE`. */
export interface NarratorInfo {
  provider: Provider;
  language: "en-gb" | "en-us" | "pt-br" | "es-mx" | "es-es";
  name: string;
  gender: "female" | "male";
  description: string;
  license: "Apache-2.0" | "CC-BY-NC-4.0";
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

/** The language of the narration of a root (#1429, #1449, #1418): the required `language` field of
 * its `aula.json`. `"en"` narrates in English (its voices are British and American English),
 * `"pt-BR"` in Brazilian Portuguese, and `"es-419"` in Latin American Spanish. The language is a
 * fact of the root, resolved onto each video (`ResolvedVideo.language`); it is not a theme field and no
 * video gives it. */
export type NarrationLanguage = "en" | "pt-BR" | "es-419";

/** The one registry of the narration languages: the facts of each declared language, keyed by its
 * tag. Dispatch on a language is a lookup here (or in the per-layer table of the same shape, in
 * `@beff/aula-narration`), never a branch on its tag: a new language is a new row here and in
 * those tables, with no new branch anywhere. `voiceLanguages` are the catalogue locales
 * (`NarratorInfo.language`) of the Phonon voices that speak the language, in dialog order.
 * `ambiguousList` is true when the engine has an ambiguous-word list for the language (today
 * English only; a language with no such list and no dictionary to miss gets the check's
 * `missing-data` note instead, #1462). */
export interface NarrationLanguageInfo {
  voiceLanguages: readonly NarratorInfo["language"][];
  ambiguousList: boolean;
}

/** The registry of the narration languages, by tag. */
export const NARRATION_LANGUAGES: Readonly<Record<NarrationLanguage, NarrationLanguageInfo>> = {
  en: { voiceLanguages: ["en-gb", "en-us"], ambiguousList: true },
  "pt-BR": { voiceLanguages: ["pt-br"], ambiguousList: false },
  "es-419": { voiceLanguages: ["es-mx", "es-es"], ambiguousList: false },
};

/** The terminal language of every registry fallback (the `uiStrings` pattern of
 * `@beff/aula-video`: exact tag, then base subtag, then this language): a language with no row of
 * its own in a table falls back to this language's row. It is fallback mechanics, not an assumed
 * narration language: a root declares its language in `aula.json`, required. */
export const DEFAULT_NARRATION_LANGUAGE: NarrationLanguage = "en";

/** True when `value` is a declared narration language (a key of `NARRATION_LANGUAGES`). */
export const isNarrationLanguage = (value: unknown): value is NarrationLanguage =>
  typeof value === "string" && Object.hasOwn(NARRATION_LANGUAGES, value);

/** The registry row of `language`: its own row, or the default language's row for a tag the
 * registry does not declare — and for an absent language at runtime, which the cue protocol
 * defines as the default language (`Cue.language` of `@beff/aula-narration`: "absent is
 * English"; `Narrators.of`: "`"en"` by default"). Exact tag, then the terminal default, the
 * `uiStrings` pattern of `@beff/aula-video`; one resolver, so no caller branches on a tag. */
export function narrationLanguageInfo(language: NarrationLanguage): NarrationLanguageInfo {
  const row: NarrationLanguageInfo | null | undefined = NARRATION_LANGUAGES[language];
  return row ?? NARRATION_LANGUAGES[DEFAULT_NARRATION_LANGUAGE];
}

/** True when `voice` speaks `language` (#1429, #1438, #1418): `aula/aula` is a voice of every
 * language (the language gives its model); each Phonon voice speaks the language of its catalogue
 * locale (`narrationLanguageInfo(language).voiceLanguages`): the `es-mx` and `es-es` voices speak
 * `"es-419"` (#1440). An absent or undeclared language resolves to the default language's row
 * (`narrationLanguageInfo`), as it did when this was a fallthrough branch. */
export function speaks(voice: Voice, language: NarrationLanguage): boolean {
  const info: NarratorInfo = NARRATORS[voice];
  if (info.provider === "aula") return true;
  return narrationLanguageInfo(language).voiceLanguages.includes(info.language);
}

/** True when `voice` is non-commercial: the license of its model forbids commercial use. */
export const nonCommercial = (voice: Voice): boolean => (NARRATORS[voice] as NarratorInfo).license === "CC-BY-NC-4.0";

/** The notice of a video that a non-commercial voice speaks (#1438). aula adds it to the notice
 * of the video (`theme.picture.notice`); no theme field removes it. */
export const VOICE_NOTICE = "Voice: Phonon 40M by Gradium (CC BY-NC 4.0). Not for commercial use.";
