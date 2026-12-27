// The engine's catalog for the tests of the page. The tests of the page run in
// happy-dom, with no Node engine: catalog.json is the engine's catalog (test/catalog.test.ts).
import { catalogLanguage, type NarrationCatalog, type NarrationLanguage } from "aula-engine";

import type { PlayerVoice } from "aula-engine/contract";

import catalog from "./catalog.json" with { type: "json" };

import { reduce, start, type UiState } from "../../src/ui/state.ts";

/** The engine's catalog: the narration languages and the voices. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- catalog.json is the engine's catalog (test/catalog.test.ts)
export const CATALOG = catalog as NarrationCatalog;

/** The voices of the catalog that speak `language`: a prebuilt video can have each of them. */
export const spokenBy = (language: NarrationLanguage): string[] =>
  CATALOG.voices
    .filter((voice) => catalogLanguage(CATALOG, language).locales.includes(voice.locale))
    .map((voice) => voice.id);

/** The voices `ids`, as the start of a page has them. */
export const voices = (ids: readonly string[]): PlayerVoice[] =>
  CATALOG.voices
    .filter(({ id }) => ids.includes(id))
    .map(({ id, name, locale, gender, description }) => ({ id, name, locale, gender, description }));

/** The start state of the UI of a page in `language` (`start` of ui/state.ts) that has read the
 * mix of its site. */
export const started = (language: NarrationLanguage): UiState =>
  reduce(start(language, "full", false, true), { type: "mix", mix: CATALOG.mix }).state;
