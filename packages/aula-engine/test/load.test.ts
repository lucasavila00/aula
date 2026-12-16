import { readFile } from "node:fs/promises";

import { expect, test } from "vitest";

import { compileEngineModules, initG2p, initTaggerPt, loadEngine, useTaggerPtFiles } from "../src/load.ts";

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

// The pt-BR tagger loads on its first use only: the source of its files is a plain
// function that counts its reads. The workers keep their modules from file to file, so a test
// file before this one (a pt-BR caption) may have loaded the tagger already: then this source is
// never read.
test("the pt-BR tagger reads its files on the first initTaggerPt() only", { timeout: 30_000 }, async () => {
  const data = new URL("../../../crates/aula-voice-g2p/data/", import.meta.url);
  let reads = 0;
  useTaggerPtFiles(async () => {
    reads += 1;
    return {
      weights: await readFile(new URL("tagger_pt.bin", data)),
      labels: await readFile(new URL("labels_pt.txt", data)),
    };
  });
  await loadEngine();
  await initG2p();
  expect(reads).toBe(0);
  await Promise.all([initTaggerPt(), initTaggerPt()]);
  await initTaggerPt();
  expect(reads).toBeLessThanOrEqual(1);
});
