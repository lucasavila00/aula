// The engine's catalog for the tests of the page: the site bundle gives it to the page, and the
// page data gives the voices of the site that speak its language.
import { catalogLanguage, getCatalogMemoized, type NarrationLanguage } from "aula-engine";
import { nodeEngine } from "@beff/aula/node";

import { start, type UiState } from "../../src/ui/state.ts";

/** The engine's catalog: the narration languages and the voices. */
export const CATALOG = await getCatalogMemoized(await nodeEngine());

/** The voices of a site in `language` (`PageData.voices`): aula-voice and the voices of the locales
 * of the language. */
export const pageVoices = (language: NarrationLanguage): string[] =>
  CATALOG.voices
    .filter((voice) => voice.provider === "aula" || catalogLanguage(CATALOG, language).locales.includes(voice.locale))
    .map((voice) => voice.id);

/** The start state of the UI of a page in `language` (`start` of ui/state.ts) that has read the
 * catalog of its site bundle. */
export const started = (language: NarrationLanguage): UiState => ({
  ...start(language, pageVoices(language)),
  catalog: CATALOG,
});
