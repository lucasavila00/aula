// The engine's catalog for the tests of the page. The tests of the page run in
// happy-dom, with no Node engine: catalog.json is the engine's catalog (test/catalog.test.ts).
import type { NarrationCatalog, NarrationLanguage } from "aula-engine";

import type { PlayerVoice } from "aula-engine/contract";

import catalog from "./catalog.json" with { type: "json" };

import { reduce, start, type UiState } from "../../src/ui/state.ts";

/** The engine's catalog: the narration languages and the voices of aula. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- catalog.json is the engine's catalog (test/catalog.test.ts)
export const CATALOG = catalog as NarrationCatalog;

/** The voices of the speech server of an install. */
const SERVER_VOICES: readonly PlayerVoice[] = [
  { id: "acme/zoey", name: "Zoey", locale: "en-US", gender: "female", description: "A warm voice." },
  { id: "acme/maeve", name: "Maeve", locale: "en-GB", gender: "female", description: "A sparky voice." },
  { id: "acme/hugh", name: "Hugh", locale: "en-GB", gender: "male", description: "A soft voice." },
  { id: "acme/elodie-rose", name: "Elodie-Rose", locale: "en-GB", gender: "female", description: "A calm voice." },
  { id: "acme/matilda", name: "Matilda", locale: "en-AU", gender: "female", description: "A bright voice." },
];

/** Each voice that a video can have on an install: those of aula, then those of its speech server. */
export const VOICES: readonly PlayerVoice[] = [
  ...CATALOG.voices.map(({ id, name, locale, gender, description }) => ({ id, name, locale, gender, description })),
  ...SERVER_VOICES,
];

/** The voices that speak `language`: a prebuilt video can have each of them. */
export const spokenBy = (language: NarrationLanguage): string[] =>
  VOICES.filter((voice) => voice.locale.split("-")[0] === language.split("-")[0]).map((voice) => voice.id);

/** The voices `ids`, as the start of a page has them. */
export const voices = (ids: readonly string[]): PlayerVoice[] => VOICES.filter(({ id }) => ids.includes(id));

/** The start state of the UI of a page in `language` (`start` of ui/state.ts) that has read the
 * mix of its site. */
export const started = (language: NarrationLanguage): UiState =>
  reduce(start(language, "full", false, true), { type: "mix", mix: CATALOG.mix }).state;
