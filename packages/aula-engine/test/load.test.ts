import { readFile } from "node:fs/promises";

import { expect, test } from "vitest";

import {
  compileEngineModules,
  initG2p,
  initTagger,
  loadEngine,
  setNarrationLanguage,
  useTaggerFiles,
} from "../src/load.ts";

// The page of the player compiles each core file of the engine for its pool workers (#939). A
// file of the list that the engine build did not write stops the page: here it is an error.
test("each core file of the engine component compiles", { timeout: 30_000 }, async () => {
  const modules = Object.values(await compileEngineModules());
  expect(modules.length).toBeGreaterThan(0);
  // The lib of this package has no WebAssembly types: the tag of a compiled module.
  expect(modules.map((module) => Object.prototype.toString.call(module))).toEqual(
    modules.map(() => "[object WebAssembly.Module]"),
  );
});

// The tagger of a language loads on its first use only, and only when the narration language
// (the root's aula.json) is that language: the source of its files is a plain function that
// counts its reads. The workers keep their modules from file to file, so a test file before this
// one (a pt-BR or es caption) may have loaded a tagger already: then this source is never read
// for it.
test(
  "the tagger of a language reads its files on its first initTagger() only, and only for its own language",
  { timeout: 30_000 },
  async () => {
    const data = new URL("../../../crates/aula-voice-g2p/data/", import.meta.url);
    const reads: string[] = [];
    const code = { "pt-BR": "pt", es: "es" } as const;
    useTaggerFiles(async (language) => {
      reads.push(language);
      return {
        weights: await readFile(new URL(`tagger_${code[language]}.bin`, data)),
        labels: await readFile(new URL(`labels_${code[language]}.txt`, data)),
      };
    });
    await loadEngine();
    await initG2p();
    // An en or pt-BR root never reads the files of the Spanish tagger.
    for (const language of ["en", "pt-BR"] as const) {
      setNarrationLanguage(language);
      expect(() => initTagger("es")).toThrow('the es tagger loads only for a root whose aula.json language is "es"');
    }
    setNarrationLanguage("en");
    expect(() => initTagger("pt-BR")).toThrow('loads only for a root whose aula.json language is "pt-BR"');
    expect(reads).toEqual([]);
    setNarrationLanguage("pt-BR");
    await Promise.all([initTagger("pt-BR"), initTagger("pt-BR")]);
    await initTagger("pt-BR");
    expect(reads).not.toContain("es");
    setNarrationLanguage("es");
    await Promise.all([initTagger("es"), initTagger("es")]);
    await initTagger("es");
    // At most one read of each language.
    expect(reads.filter((language) => language === "pt-BR").length).toBeLessThanOrEqual(1);
    expect(reads.filter((language) => language === "es").length).toBeLessThanOrEqual(1);
  },
);
