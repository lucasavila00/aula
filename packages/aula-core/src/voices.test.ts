// The one registry of the narration languages (`NARRATION_LANGUAGES`): each declared language's
// row, the guard, and `speaks` as a lookup over the rows — no branch on a language tag.
import { expect, test } from "vitest";

import {
  DEFAULT_NARRATION_LANGUAGE,
  isNarrationLanguage,
  NARRATION_LANGUAGES,
  NARRATORS,
  speaks,
  voices,
  type NarrationLanguage,
} from "./index.ts";

test("each declared language has a registry row, and the default is one of them", () => {
  expect(Object.keys(NARRATION_LANGUAGES).toSorted()).toEqual(["en", "es-419", "pt-BR"]);
  expect(NARRATION_LANGUAGES[DEFAULT_NARRATION_LANGUAGE]).toBeDefined();
  for (const language of Object.keys(NARRATION_LANGUAGES).filter(isNarrationLanguage)) {
    expect(NARRATION_LANGUAGES[language].voiceLanguages.length).toBeGreaterThan(0);
  }
  // English has the ambiguous list; the localized languages have none (#1462).
  expect(NARRATION_LANGUAGES.en.ambiguousList).toBe(true);
  expect(NARRATION_LANGUAGES["pt-BR"].ambiguousList).toBe(false);
  expect(NARRATION_LANGUAGES["es-419"].ambiguousList).toBe(false);
});

test("every Phonon voice's locale is a row of the language it speaks", () => {
  for (const voice of voices) {
    const info = NARRATORS[voice];
    if (info.provider === "aula") continue;
    const languages = Object.keys(NARRATION_LANGUAGES)
      .filter(isNarrationLanguage)
      .filter((language) => NARRATION_LANGUAGES[language].voiceLanguages.includes(info.language));
    expect(languages).toHaveLength(1);
    expect(speaks(voice, languages[0]!)).toBe(true);
  }
});

test("aula/aula speaks every declared language; each Phonon voice speaks only its own (#1429, #1438, #1418)", () => {
  for (const language of Object.keys(NARRATION_LANGUAGES).filter(isNarrationLanguage)) {
    expect(speaks("aula/aula", language)).toBe(true);
  }
  for (const voice of voices.filter((each) => NARRATORS[each].provider === "phonon")) {
    const speaking = Object.keys(NARRATION_LANGUAGES)
      .filter(isNarrationLanguage)
      .filter((language) => speaks(voice, language));
    expect(speaking).toHaveLength(1);
  }
  // No Phonon voice speaks es-419 yet.
  expect(voices.filter((voice) => speaks(voice, "es-419"))).toEqual(["aula/aula"]);
  expect(voices.filter((voice) => speaks(voice, "pt-BR"))).toContain("aula/aula");
  expect(voices.filter((voice) => speaks(voice, "pt-BR"))).not.toContain("phonon/hugh");
});

test("the guard accepts the declared tags and nothing else", () => {
  expect(isNarrationLanguage("en")).toBe(true);
  expect(isNarrationLanguage("pt-BR")).toBe(true);
  expect(isNarrationLanguage("es-419")).toBe(true);
  expect(isNarrationLanguage("fr")).toBe(false);
  expect(isNarrationLanguage("en-GB")).toBe(false);
  expect(isNarrationLanguage("")).toBe(false);
  expect(isNarrationLanguage(3)).toBe(false);
  expect(isNarrationLanguage(null)).toBe(false);
  expect(isNarrationLanguage(undefined)).toBe(false);
});

// Past the type, an undeclared tag flows through the same lookups: aula-voice (the voice of every
// language) still speaks it, and no Phonon voice claims it — its row is empty, not the default's.
test("an undeclared language has no Phonon voice and still has aula/aula", () => {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a tag with no registry row, past the type on purpose: the lookup's fallback is what is pinned
  const fake = "fr" as unknown as NarrationLanguage;
  expect(speaks("aula/aula", fake)).toBe(true);
  expect(speaks("phonon/hugh", fake)).toBe(false);
  expect(speaks("phonon/manuela-lu", fake)).toBe(false);
});
