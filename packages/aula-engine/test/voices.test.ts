// The registry of the narration languages and of the voices is the engine's (`catalog` of the
// `site` interface): the catalog of a bag, read one time, and the lookups of its rows.
import { expect, test } from "vitest";

import { getEngine } from "../src/load.ts";
import { memoryStorage } from "../src/run-storage.ts";
import { catalogLanguage, catalogVoice, getCatalogMemoized } from "../src/voices.ts";
import { countingAssets } from "./fixtures/assets.ts";

test("the catalog has the languages, the voices and the shared numbers", { timeout: 30_000 }, async () => {
  await using runStorage = memoryStorage();
  const bag = { assets: countingAssets(), runStorage };
  const catalog = await getCatalogMemoized(bag);
  expect(await getCatalogMemoized(bag)).toBe(catalog);
  expect(catalog.languages.map((row) => [row.language, row.tag])).toEqual([
    ["en", "en"],
    ["pt-br", "pt-BR"],
    ["es", "es"],
  ]);
  expect(catalogLanguage(catalog, "es").locales).toEqual(["es-419", "es-MX", "es-ES"]);
  expect(catalog.voices[0]?.id).toBe("aula/george");
  expect(catalog.languages.map((row) => row.defaultVoice)).toEqual(["aula/george", "aula/dora-pt", "aula/dora-es"]);
  expect(getEngine(bag).site.defaultVoice("pt-br")).toBe("aula/dora-pt");
  expect(catalog.voices.map((voice) => voice.id)).toContain("phonon/hugh");
  expect({
    rate: catalog.sampleRate,
    fps: catalog.fps,
    frame: catalog.frameSeconds,
    words: catalog.sentenceWords,
  }).toEqual({
    rate: 24_000,
    fps: 60,
    frame: 1 / 60,
    words: 22,
  });
  expect(catalogVoice(catalog, "aula/george").notice).toBeUndefined();
  expect(catalogVoice(catalog, "phonon/hugh").notice).toBeUndefined();
  expect(catalogVoice(catalog, "phonon/debora").notice).toBe(
    "Voice: Phonon 40M by Gradium (CC BY-NC 4.0). Not for commercial use.",
  );
  expect(() => catalogVoice(catalog, "nope")).toThrow("the catalog has no voice nope");
});

test(
  "the files of a voice in a language, and its key: its id and the start of each pin",
  { timeout: 30_000 },
  async () => {
    await using runStorage = memoryStorage();
    const bag = { assets: countingAssets(), runStorage };
    const catalog = await getCatalogMemoized(bag);
    const { site } = getEngine(bag);
    // The voices of English: the aula voice and the voices of its locales.
    const { locales } = catalogLanguage(catalog, "en");
    const english = catalog.voices.filter((voice) => locales.includes(voice.locale));
    const keys = english.map((voice) => site.voiceFiles(voice.id, "en").key);
    expect(new Set(keys).size).toBe(english.length);
    const hugh = site.voiceFiles("phonon/hugh", "en");
    expect(hugh.key.startsWith("phonon/hugh:")).toBe(true);
    for (const file of hugh.files) expect(hugh.key).toContain(file.sha256.slice(0, 12));
    // The default aula voice of the language comes first in the files of a Phonon voice.
    const george = site.voiceFiles("aula/george", "en");
    expect(george.files).toEqual(catalogVoice(catalog, "aula/george").files);
    expect(hugh.files[0]).toEqual(george.files[0]);
    // Each aula voice has its language's weights and refuses another language.
    const portuguese = site.voiceFiles("aula/dora-pt", "pt-br");
    expect(portuguese.files).toEqual(catalogVoice(catalog, "aula/dora-pt").files);
    expect(portuguese.files.map((file) => [file.host, file.name])).toEqual([
      [
        `${site.hostedOrigin()}/aula-cdn/aula-voice/models/aula-voice-pt-br/`,
        expect.stringMatching(/^aula-voice-[0-9a-f]{8}\.avw$/),
      ],
    ]);
    expect(portuguese.key).not.toBe(site.voiceFiles("aula/dora-es", "es").key);
    expect(() => site.voiceFiles("aula/george", "pt-br")).toThrow("--voice aula/george cannot speak a pt-BR video");
    // A Phonon voice speaks only its language.
    expect(() => site.voiceFiles("phonon/hugh", "pt-br")).toThrow("--voice phonon/hugh cannot speak a pt-BR video");
  },
);
