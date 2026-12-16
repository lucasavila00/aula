import { readFile } from "node:fs/promises";

import { expect, test, vi } from "vitest";

import { compileEngineModules, initG2p, initTagger, loadEngine, useTaggerFiles } from "../src/load.ts";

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

// The tagger of a language loads on its first use only: the source of its files is a plain
// function that counts its reads. A pt-BR root (or an en root, whose tagger is in the G2P data)
// never reads the files of the Spanish tagger. The workers keep their modules from file to file,
// so a test file before this one (a pt-BR or es caption) may have loaded a tagger already: then
// this source is never read for it.
test("the tagger of a language reads its files on its first initTagger() only", { timeout: 30_000 }, async () => {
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
  expect(reads).toEqual([]);
  await Promise.all([initTagger("en"), initTagger("pt-BR"), initTagger("pt-BR")]);
  await initTagger("pt-BR");
  expect(reads).not.toContain("es");
  await Promise.all([initTagger("es"), initTagger("es")]);
  await initTagger("es");
  // At most one read of each language.
  expect(reads.filter((language) => language === "pt-BR").length).toBeLessThanOrEqual(1);
  expect(reads.filter((language) => language === "es").length).toBeLessThanOrEqual(1);
});

// A pt-BR or es run that reads no English text reads no file of the English G2P data: a new copy
// of the loader (no load of the setup file), with a source of the G2P files that counts its reads.
test("a pt-BR or es run reads no file of the English G2P data", { timeout: 60_000 }, async () => {
  const english = ["gb_gold.bin", "gb_silver.bin", "spacy_en.bin", "tagger.bin"];
  const data = new URL("../../../crates/aula-voice-g2p/data/", import.meta.url);
  for (const language of ["pt-BR", "es"] as const) {
    vi.resetModules();
    const fresh = await import("../src/load.ts");
    const reads: string[] = [];
    fresh.useG2pFiles(async (name) => {
      reads.push(name);
      return fresh.readG2pFile(name, false);
    });
    const code = { "pt-BR": "pt", es: "es" } as const;
    fresh.useTaggerFiles(async (of) => ({
      weights: await readFile(new URL(`tagger_${code[of]}.bin`, data)),
      labels: await readFile(new URL(`labels_${code[of]}.txt`, data)),
    }));
    await fresh.loadEngine();
    await fresh.initText(language);
    await fresh.initTagger(language);
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.filter((name) => english.includes(name))).toEqual([]);
  }
});
