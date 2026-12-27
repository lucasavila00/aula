// The registry of the narration languages and of the voices is the engine's (`catalog` of the
// `site` interface): the catalog of a bag, read one time, and the lookups of its rows.
import { expect, test } from "vitest";

import { getEngine } from "../src/load.ts";
import { memoryStorage } from "../src/run-storage.ts";
import { catalogLanguage, catalogVoice } from "../src/voices.ts";
import { getCatalogMemoized } from "../src/run-engine.ts";
import { countingAssets } from "./fixtures/assets.ts";

test("the catalog has the languages, the voices and the shared numbers", { timeout: 10_000 }, async () => {
  await using runStorage = memoryStorage();
  const bag = { assets: countingAssets(), runStorage };
  const catalog = await getCatalogMemoized(bag);
  expect(await getCatalogMemoized(bag)).toBe(catalog);
  expect(catalog.languages.map((row) => row.language)).toEqual(["en", "pt-BR", "es"]);
  expect(catalogLanguage(catalog, "es").defaultVoice).toBe("aula/dora-es");
  expect(catalog.languages.map((row) => row.defaultVoice)).toEqual(["aula/george", "aula/dora-pt", "aula/dora-es"]);
  expect(getEngine(bag).site.defaultVoice("pt-BR")).toBe("aula/dora-pt");
  expect(catalog.voices.map((voice) => voice.id)).toEqual(["aula/george", "aula/dora-pt", "aula/dora-es"]);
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
  expect(catalogVoice(catalog, "aula/george").files).toHaveLength(1);
  expect(() => catalogVoice(catalog, "nope")).toThrow("the catalog has no voice nope");
});
