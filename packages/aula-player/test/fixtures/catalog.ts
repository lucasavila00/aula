// The engine's catalog for the tests of the page: the site bundle gives it to the page, and the
// page data gives the voices of the site that speak its language. The tests of the page run in
// happy-dom, with no Node engine: catalog.json is the engine's catalog (test/catalog.test.ts).
import { catalogLanguage, type NarrationCatalog, type NarrationLanguage } from "aula-engine";

import catalog from "./catalog.json" with { type: "json" };

import { start, type UiState } from "../../src/ui/state.ts";

/** The engine's catalog: the narration languages and the voices. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- catalog.json is the engine's catalog (test/catalog.test.ts)
export const CATALOG = catalog as NarrationCatalog;

/** The voices of a site of `aula site` in `language` (`PageData.voices`): aula-voice and the voices
 * of the locales of the language, but the voices of aula-cloud. */
export const pageVoices = (language: NarrationLanguage): string[] =>
  CATALOG.voices
    .filter(
      (voice) =>
        voice.provider === "aula" ||
        (voice.provider !== "cloud" && catalogLanguage(CATALOG, language).locales.includes(voice.locale)),
    )
    .map((voice) => voice.id);

/** The start state of the UI of a page in `language` (`start` of ui/state.ts) that has read the
 * catalog of its site bundle. */
export const started = (language: NarrationLanguage): UiState =>
  start(language, pageVoices(language), "full", CATALOG, null);
