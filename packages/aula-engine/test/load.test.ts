import { readFile } from "node:fs/promises";

import { expect, test, vi } from "vitest";

import { Lazy } from "../src/lazy.ts";
import { engineClient, initG2p, initTagger, useTaggerFiles } from "../src/load.ts";
import { compileEngine } from "../src/capability.ts";

/** A source of the engine's files that counts the reads of each file. */
function countingFiles(): { reads: Map<string, number>; file: (url: URL) => Promise<Uint8Array<ArrayBuffer>> } {
  const reads = new Map<string, number>();
  return {
    reads,
    file: async (url) => {
      reads.set(url.href, (reads.get(url.href) ?? 0) + 1);
      return readFile(url);
    },
  };
}

// The page of the player compiles each core file of the engine for its pool workers (#939). A
// file of the list that the engine build did not write stops the page: here it is an error.
test("each core file of the engine component compiles, from one read of each file", { timeout: 30_000 }, async () => {
  const { reads, file } = countingFiles();
  const modules = Object.values(await compileEngine(file));
  expect(modules.length).toBeGreaterThan(0);
  // The lib of this package has no WebAssembly types: the tag of a compiled module.
  expect(modules.map((module) => Object.prototype.toString.call(module))).toEqual(
    modules.map(() => "[object WebAssembly.Module]"),
  );
  expect(reads.size).toBe(modules.length);
  expect([...reads.values()].every((count) => count === 1)).toBe(true);
});

test("a lazy engine reads each file one time, for all its calls", { timeout: 30_000 }, async () => {
  const { reads, file } = countingFiles();
  await using lazies = Lazy.scope();
  const getEngine = lazies.async(async () => engineClient(await compileEngine(file)));
  const [first, second] = await Promise.all([getEngine(), getEngine()]);
  expect(await getEngine()).toBe(first);
  expect(second).toBe(first);
  expect(reads.size).toBeGreaterThan(0);
  expect([...reads.values()].every((count) => count === 1)).toBe(true);
});

test("two clients of the same modules share no state", { timeout: 30_000 }, async () => {
  const { reads, file } = countingFiles();
  const modules = await compileEngine(file);
  const [first, second] = await Promise.all([engineClient(modules), engineClient(modules)]);
  // The clients read no file: they instantiate the compiled modules.
  expect([...reads.values()].every((count) => count === 1)).toBe(true);
  expect(first.engine).not.toBe(second.engine);
  first.engine.setInk("#123456");
  second.engine.setInk("#654321");
  expect(first.engine.ink()).toBe("#123456");
  expect(second.engine.ink()).toBe("#654321");
});

test("a client refuses a value that is not a compiled core module", async () => {
  await expect(engineClient({})).rejects.toThrow(/has no compiled core module/);
});

// The tagger of a language loads on its first use only: the source of its files is a plain
// function that counts its reads. A pt-BR root (or an en root, whose tagger is in the G2P data)
// never reads the files of the Spanish tagger.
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
  const client = await engineClient(await compileEngine((url) => readFile(url)));
  await initG2p(client);
  expect(reads).toEqual([]);
  await Promise.all([initTagger(client, "en"), initTagger(client, "pt-BR"), initTagger(client, "pt-BR")]);
  await initTagger(client, "pt-BR");
  expect(reads).toEqual(["pt-BR"]);
  await Promise.all([initTagger(client, "es"), initTagger(client, "es")]);
  await initTagger(client, "es");
  expect(reads).toEqual(["pt-BR", "es"]);
});

// A pt-BR or es run that reads no English text reads no file of the English G2P data: a new copy
// of the loader, with a source of the G2P files that counts its reads.
test("a pt-BR or es run reads no file of the English G2P data", { timeout: 60_000 }, async () => {
  const english = ["gb_gold.bin", "gb_silver.bin", "spacy_en.bin", "tagger.bin"];
  const data = new URL("../../../crates/aula-voice-g2p/data/", import.meta.url);
  for (const language of ["pt-BR", "es"] as const) {
    vi.resetModules();
    const fresh = await import("../src/load.ts");
    const reads: string[] = [];
    fresh.useG2pFiles(async (name) => {
      reads.push(name);
      return fresh.readG2pFile(name);
    });
    const code = { "pt-BR": "pt", es: "es" } as const;
    fresh.useTaggerFiles(async (of) => ({
      weights: await readFile(new URL(`tagger_${code[of]}.bin`, data)),
      labels: await readFile(new URL(`labels_${code[of]}.txt`, data)),
    }));
    const client = await fresh.engineClient(await compileEngine((url) => readFile(url)));
    await fresh.initText(client, language);
    await fresh.initTagger(client, language);
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.filter((name) => english.includes(name))).toEqual([]);
  }
});
