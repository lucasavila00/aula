// The voices and the mix of the music in the tests of the page.
import type { BedMix, NarrationLanguage } from "aula-engine";
import type { PlayerVoice } from "aula-engine/contract";

import { reduce, startState, type UiState } from "../../src/ui/state.ts";

/** The mix of a site. */
export const MIX: BedMix = {
  underVoiceLu: 28,
  ducksDb: { pulse: -14, piano: -12, pad: -11, bass: -6 },
  cardDuckDb: -6,
  holdSeconds: 4,
  duckLeadSeconds: 1,
  releaseDelaySeconds: 0.5,
  duckReleaseSeconds: 5,
};

/** The voices of an install: those of aula, then those of its speech server. */
export const VOICES: readonly PlayerVoice[] = [
  {
    id: "aula/george",
    name: "George",
    locale: "en-GB",
    gender: "male",
    description: "aula's own voice.",
    version: "0.0.21-george",
    provider: "aula",
  },
  {
    id: "aula/dora-pt",
    name: "Dora",
    locale: "pt-BR",
    gender: "female",
    description: "aula's own voice.",
    version: "0.0.4-pt-br",
    provider: "aula",
  },
  {
    id: "aula/dora-es",
    name: "Dora",
    locale: "es-419",
    gender: "female",
    description: "aula's own voice.",
    version: "0.0.5-es-419",
    provider: "aula",
  },
  {
    id: "acme/zoey",
    name: "Zoey",
    locale: "en-US",
    gender: "female",
    description: "A warm voice.",
    version: "1",
    provider: "acme",
  },
  {
    id: "acme/maeve",
    name: "Maeve",
    locale: "en-GB",
    gender: "female",
    description: "A sparky voice.",
    version: "1",
    provider: "acme",
  },
  {
    id: "acme/hugh",
    name: "Hugh",
    locale: "en-GB",
    gender: "male",
    description: "A soft voice.",
    version: "2",
    provider: "acme",
  },
  {
    id: "acme/elodie-rose",
    name: "Elodie-Rose",
    locale: "en-GB",
    gender: "female",
    description: "A calm voice.",
    version: "1",
    provider: "acme",
  },
  {
    id: "acme/matilda",
    name: "Matilda",
    locale: "en-AU",
    gender: "female",
    description: "A bright voice.",
    version: "1",
    provider: "acme",
  },
];

/** The voices that speak `language`: a prebuilt video can have each of them. */
export const spokenBy = (language: NarrationLanguage): string[] =>
  VOICES.filter((voice) => voice.locale.split("-")[0] === language.split("-")[0]).map((voice) => voice.id);

/** The voices `ids`, as the start of a page has them. */
export const voices = (ids: readonly string[]): PlayerVoice[] => VOICES.filter(({ id }) => ids.includes(id));

/** The start state of the UI of a page in `language` (`startState` of ui/state.ts) that has read the
 * mix of its site. */
export const started = (language: NarrationLanguage): UiState =>
  reduce(startState(language, "full", false, true), { type: "mix", mix: MIX }).state;
