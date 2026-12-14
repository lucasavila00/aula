// The table of the voices (#934): each entry meets the rules that each voice must meet.
import {
  isNarrationLanguage,
  NARRATION_LANGUAGES,
  NARRATORS,
  nonCommercial,
  speaks,
  voices,
  type NarrationLanguage,
} from "@beff/aula-core";
import { expect, test } from "vitest";

import {
  AULA_VOICE_HOST,
  AULA_VOICE_HOST_ES,
  AULA_VOICE_HOST_PT,
  AULA_VOICE_WEIGHT_FILES,
  AULA_VOICE_WEIGHTS,
  AULA_VOICE_WEIGHTS_ES,
  AULA_VOICE_WEIGHTS_PT,
  aulaVoiceOf,
  LANGUAGE_PIPES,
  languagePipe,
} from "../src/aula-voice.ts";
import { KOKORO_VOCAB } from "../src/vocab.ts";
import { VOICES, voiceFiles, voiceKey } from "../src/voices.ts";

test("the table has one entry for each voice, with its own id and the provider of its id", () => {
  expect(Object.keys(VOICES).toSorted()).toEqual([...voices].toSorted());
  for (const voice of voices) {
    expect(VOICES[voice].id).toBe(voice);
    expect(VOICES[voice].provider).toBe(NARRATORS[voice].provider);
    expect(voice.startsWith(`${VOICES[voice].provider}/`)).toBe(true);
  }
});

test("each voice is 24 kHz, with a language, a license and pinned files", () => {
  for (const voice of voices) {
    const entry = VOICES[voice];
    expect(entry.sampleRate).toBe(24_000);
    expect(["en-GB", "en-US", "pt-BR", "es-MX", "es-ES"]).toContain(entry.language);
    expect(entry.card.license).not.toBe("");
    expect(entry.card.source).toMatch(/^https:\/\//);
    expect(entry.files.length).toBeGreaterThan(0);
    for (const file of entry.files) {
      expect(file.url).toMatch(/^https:\/\//);
      expect(file.bytes).toBeGreaterThan(0);
      expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  }
});

test("the key of a voice has its id and its pins, and each voice has its own key", () => {
  const keys = voices.map((voice) => voiceKey(voice, "en"));
  expect(new Set(keys).size).toBe(voices.length);
  for (const voice of voices) {
    expect(voiceKey(voice, "en").startsWith(`${voice}:`)).toBe(true);
    for (const file of VOICES[voice].files) expect(voiceKey(voice, "en")).toContain(file.sha256.slice(0, 12));
  }
});

test("aula/aula speaking pt-BR has the pt-BR weights, its host and its own key", () => {
  const files = voiceFiles("aula/aula", "pt-BR");
  expect(files).toHaveLength(1);
  expect(files[0]?.sha256).toBe("6d322126e41cbc04151633d312d9e6d16d56a98fc704ff8005f2eff59587d1ea");
  expect(files[0]?.path).toBe("6d322126e41cbc04151633d312d9e6d16d56a98fc704ff8005f2eff59587d1ea/aula-voice.avw");
  expect(files[0]?.url).toBe(
    "https://lucasavila00.github.io/aula-voice/models/aula-voice-pt-br/6d322126e41cbc04151633d312d9e6d16d56a98fc704ff8005f2eff59587d1ea/aula-voice.avw",
  );
  expect(voiceKey("aula/aula", "pt-BR")).not.toBe(voiceKey("aula/aula", "en"));
  expect(voiceKey("aula/aula", "pt-BR")).toContain("6d322126e41c");
  // English does not change.
  expect(voiceFiles("aula/aula", "en")[0]?.sha256).toBe(VOICES["aula/aula"].files[0]?.sha256);
});

test("the Spanish Phonon voices run Phonon 40M es, CC BY-NC 4.0, and speak only es-419 (#1440)", () => {
  const spanish = voices.filter((voice) => VOICES[voice].language.startsWith("es-"));
  expect(spanish).toHaveLength(25);
  expect(spanish.filter((voice) => VOICES[voice].language === "es-MX")).toHaveLength(12);
  expect(spanish.filter((voice) => VOICES[voice].language === "es-ES")).toHaveLength(13);
  expect(spanish).toContain("phonon/rebeca");
  expect(spanish).toContain("phonon/lucia-sol");
  for (const voice of spanish) {
    expect(VOICES[voice].card.name.startsWith("Phonon 40M, voice ")).toBe(true);
    expect(VOICES[voice].card.source).toBe("https://huggingface.co/gradium/phonon-40m-es");
    expect(VOICES[voice].card.license).toBe("CC-BY-NC-4.0");
    expect(VOICES[voice].files[0]?.sha256).toBe("b90d5897e5e663c56a8975a8b2d6f7db557b9bad59ad82a82361ac56614c2a5c");
    expect(nonCommercial(voice)).toBe(true);
    expect(speaks(voice, "es-419")).toBe(true);
    expect(speaks(voice, "en")).toBe(false);
    expect(speaks(voice, "pt-BR")).toBe(false);
  }
});

test("the pt-BR Phonon voices run Phonon 40M pt, CC BY-NC 4.0, and speak only pt-BR (#1438)", () => {
  const portuguese = voices.filter((voice) => VOICES[voice].language === "pt-BR");
  expect(portuguese).toHaveLength(12);
  expect(portuguese).toContain("phonon/manuela-lu");
  expect(portuguese).toContain("phonon/debora");
  for (const voice of portuguese) {
    expect(VOICES[voice].card.name.startsWith("Phonon 40M, voice ")).toBe(true);
    expect(VOICES[voice].card.license).toBe("CC-BY-NC-4.0");
    expect(VOICES[voice].files[0]?.sha256).toBe("e1ab3d6a1a6835ab73ac1fc1b326c9a8238292c101d2050296413ab30dba7681");
    expect(NARRATORS[voice].license).toBe("CC-BY-NC-4.0");
    expect(nonCommercial(voice)).toBe(true);
    expect(speaks(voice, "pt-BR")).toBe(true);
    expect(speaks(voice, "en")).toBe(false);
  }
  // English does not change: every English voice is Apache-2.0 and speaks only English.
  for (const voice of voices.filter((each) => VOICES[each].language.startsWith("en") || each === "aula/aula")) {
    expect(nonCommercial(voice)).toBe(false);
    expect(VOICES[voice].card.license).toBe("Apache-2.0");
    expect(speaks(voice, "en")).toBe(true);
    expect(speaks(voice, "pt-BR")).toBe(voice === "aula/aula");
  }
});

test("each language's pipe row is the one its weights, host and phonemizer come from", () => {
  // The pipe table and the core registry declare the same languages.
  expect(Object.keys(LANGUAGE_PIPES).toSorted()).toEqual(Object.keys(NARRATION_LANGUAGES).toSorted());
  expect(aulaVoiceOf("en")).toEqual({ file: AULA_VOICE_WEIGHTS, host: AULA_VOICE_HOST });
  expect(aulaVoiceOf("pt-BR")).toEqual({ file: AULA_VOICE_WEIGHTS_PT, host: AULA_VOICE_HOST_PT });
  // es-419 speaks with its own model (#1418 section 4), never with the English one.
  expect(aulaVoiceOf("es-419")).toEqual({ file: AULA_VOICE_WEIGHTS_ES, host: AULA_VOICE_HOST_ES });
  expect(voiceFiles("aula/aula", "es-419")).not.toEqual(voiceFiles("aula/aula", "en"));
  for (const language of Object.keys(LANGUAGE_PIPES).filter(isNarrationLanguage)) {
    expect(typeof LANGUAGE_PIPES[language].phonemizer(new Set(KOKORO_VOCAB.keys()), {})).toBe("function");
    expect(typeof LANGUAGE_PIPES[language].cue).toBe("function");
  }
  // The pinned files a warm-up may find: the three pins, each once.
  expect(AULA_VOICE_WEIGHT_FILES.map((file) => file.sha256).toSorted()).toEqual(
    [AULA_VOICE_WEIGHTS.sha256, AULA_VOICE_WEIGHTS_PT.sha256, AULA_VOICE_WEIGHTS_ES.sha256].toSorted(),
  );
});

// An undeclared tag (only reachable past the type) takes the default language's row whole: the
// one generic fallback, with no branch of its own.
test("an undeclared language takes the default language's pipe row", () => {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a tag with no pipe row, past the type on purpose: the lookup's fallback is what is pinned
  const fake = "fr" as unknown as NarrationLanguage;
  expect(languagePipe(fake)).toBe(LANGUAGE_PIPES.en);
  expect(aulaVoiceOf(fake)).toEqual(aulaVoiceOf("en"));
});
