// The registry of the narration languages and of the voices is the engine's (`catalog` of the
// `site` interface): the catalog of a bag, read one time, and the lookups of its rows.
import { expect, test } from "vitest";

import { runEngine } from "../src/run-engine.ts";
import { memoryStorage } from "../src/run-storage.ts";
import { catalogLanguage, catalogVoice, getCatalogMemoized } from "../src/voices.ts";
import { countingAssets } from "./fixtures/assets.ts";
import { openTestRun } from "./fixtures/run.ts";

test("the catalog has the languages, the voices and the shared numbers", { timeout: 30_000 }, async () => {
  await using runStorage = memoryStorage();
  const bag = { assets: countingAssets(), runStorage };
  await using run = await openTestRun(bag);
  const catalog = await getCatalogMemoized(bag);
  expect(await getCatalogMemoized(bag)).toBe(catalog);
  expect(catalog.languages.map((row) => [row.language, row.tag])).toEqual([
    ["en", "en"],
    ["pt-br", "pt-BR"],
    ["es", "es"],
  ]);
  expect(catalogLanguage(catalog, "es").locales).toEqual(["es-MX", "es-ES"]);
  expect(catalog.voices[0]?.id).toBe("aula/aula");
  expect(catalog.voices.map((voice) => voice.id)).toContain("phonon/hugh");
  expect({ rate: catalog.sampleRate, fps: catalog.fps, words: catalog.sentenceWords }).toEqual({
    rate: 24_000,
    fps: 60,
    words: 22,
  });
  expect(catalogVoice(catalog, "aula/aula").notice).toBeUndefined();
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
    await using run = await openTestRun(bag);
    const { site } = runEngine();
    const catalog = await getCatalogMemoized(bag);
    // The voices of English: aula-voice and the voices of its locales.
    const { locales } = catalogLanguage(catalog, "en");
    const english = catalog.voices.filter((voice) => voice.provider === "aula" || locales.includes(voice.locale));
    const keys = english.map((voice) => site.voiceFiles(voice.id, "en").key);
    expect(new Set(keys).size).toBe(english.length);
    const hugh = site.voiceFiles("phonon/hugh", "en");
    expect(hugh.key.startsWith("phonon/hugh:")).toBe(true);
    for (const file of hugh.files) expect(hugh.key).toContain(file.sha256.slice(0, 12));
    // aula/aula speaks each language with the weights of that language.
    const portuguese = site.voiceFiles("aula/aula", "pt-br");
    expect(portuguese.files.map((file) => [file.host, file.name, file.sha256])).toEqual([
      [
        "https://aula.lucasavila.com/aula-voice/models/aula-voice-pt-br/",
        "aula-voice.avw",
        "b9ce01b0f64ce783b2b36bdcef521df4c48e45e4d7e47aa7b21ed6c264a4f86e",
      ],
    ]);
    expect(portuguese.key).not.toBe(site.voiceFiles("aula/aula", "en").key);
    // A Phonon voice speaks only its language.
    expect(() => site.voiceFiles("phonon/hugh", "pt-br")).toThrow("--voice phonon/hugh cannot speak a pt-BR video");
  },
);
