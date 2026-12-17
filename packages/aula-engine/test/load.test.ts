import { readFile } from "node:fs/promises";

import { expect, test } from "vitest";

import { Capabilities } from "@beff/diy";

import { Lazy, type LaziesCapability } from "../src/lazy.ts";
import { engineClient, type EngineCapability, textData, textEngine, type TextFilesCapability } from "../src/load.ts";
import { compileEngine } from "../src/capability.ts";
import { countingTextFiles } from "./fixtures/text-files.ts";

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

/** The lazy engine of its files in the scope of `capabilities`, and its text data. */
function textOf(capabilities: Capabilities<LaziesCapability | TextFilesCapability>) {
  const getEngine = capabilities.lazies.async(async () => engineClient(await compileEngine((url) => readFile(url))));
  return {
    getEngine,
    ...textData(Capabilities.extend(capabilities, Capabilities.create<EngineCapability>({ getEngine }))),
  };
}

/** The G2P data files of English. */
const ENGLISH = ["gb_gold.bin", "gb_silver.bin", "spacy_en.bin", "tagger.bin"];

// The tagger of a language loads on its first use only: the source of its files is a plain
// function that counts its reads. A pt-BR root (or an en root, whose tagger is in the G2P data)
// never reads the files of the Spanish tagger.
test("the tagger of a language reads its files on its first getTagger() only", { timeout: 30_000 }, async () => {
  const files = countingTextFiles();
  await using lazies = Lazy.scope();
  const { getEngine, getG2p, getTagger } = textOf({ lazies, textFiles: files });
  const engine = await getEngine();
  expect(files.reads).toEqual([]);
  expect(await getG2p()).toBe(engine);
  const languages = () => files.reads.filter((name) => name === "pt-BR" || name === "es");
  expect(languages()).toEqual([]);
  const tagged = await Promise.all([getTagger("en"), getTagger("pt-BR"), getTagger("pt-BR")]);
  expect(tagged.every((client) => client === engine)).toBe(true);
  await getTagger("pt-BR");
  expect(languages()).toEqual(["pt-BR"]);
  await Promise.all([getTagger("es"), getTagger("es")]);
  await getTagger("es");
  expect(languages()).toEqual(["pt-BR", "es"]);
});

// A pt-BR or es run that reads no English text reads no file of the English G2P data.
test("a pt-BR or es run reads no file of the English G2P data", { timeout: 60_000 }, async () => {
  for (const language of ["pt-BR", "es"] as const) {
    const files = countingTextFiles();
    await using lazies = Lazy.scope();
    const text = textOf({ lazies, textFiles: files });
    await textEngine(text, language);
    await text.getTagger(language);
    expect(files.reads).toContain(language);
    expect(files.reads.filter((name) => ENGLISH.includes(name))).toEqual([]);
  }
});

test("an en run reads the English G2P data one time, and no file of a tagger", { timeout: 30_000 }, async () => {
  const files = countingTextFiles();
  await using lazies = Lazy.scope();
  const text = textOf({ lazies, textFiles: files });
  await Promise.all([textEngine(text, "en"), text.getTagger("en"), text.getG2p()]);
  expect(files.reads.toSorted()).toEqual([...ENGLISH, "symbols.bin"].toSorted());
});

test("a G2P file that fails to read rejects each call with its error", { timeout: 30_000 }, async () => {
  const failed = new Error("no G2P file here");
  await using lazies = Lazy.scope();
  const { getG2p, getTagger } = textOf({
    lazies,
    textFiles: { ...countingTextFiles(), g2pFile: () => Promise.reject(failed) },
  });
  await expect(getG2p()).rejects.toBe(failed);
  await expect(getG2p()).rejects.toBe(failed);
  await expect(getTagger("en")).rejects.toBe(failed);
  await expect(getTagger("pt-BR")).rejects.toBe(failed);
});
