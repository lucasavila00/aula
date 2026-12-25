// The registry of the narration languages and of the voices is the engine's (`catalog` of the
// `site` interface): the catalog of a bag, read one time, and the lookups of its rows.
import { expect, test } from "vitest";

import { getEngine } from "../src/load.ts";
import { memoryStorage } from "../src/run-storage.ts";
import { catalogLanguage, catalogVoice } from "../src/voices.ts";
import { getCatalogMemoized } from "../src/run-engine.ts";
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
  expect(catalogLanguage(catalog, "es").locales).toEqual(["es-419"]);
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
  // The engine speaks a voice with files. A voice with none is of the speech server.
  expect(catalogVoice(catalog, "phonon/hugh").files).toEqual([]);
  expect(() => catalogVoice(catalog, "nope")).toThrow("the catalog has no voice nope");
});

test("the files of the live voice of a language", { timeout: 30_000 }, async () => {
  await using runStorage = memoryStorage();
  const bag = { assets: countingAssets(), runStorage };
  const catalog = await getCatalogMemoized(bag);
  const { site } = getEngine(bag);
  expect(site.voiceFiles("en")).toEqual(catalogVoice(catalog, "aula/george").files);
  const portuguese = site.voiceFiles("pt-br");
  expect(portuguese).toEqual(catalogVoice(catalog, "aula/dora-pt").files);
  expect(portuguese.map((file) => [file.host, file.name])).toEqual([
    [
      `${site.hostedOrigin()}/aula-cdn/aula-voice/models/aula-voice-pt-br/`,
      expect.stringMatching(/^aula-voice-[0-9a-f]{8}\.avw$/),
    ],
  ]);
});
