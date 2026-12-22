import { expect, test } from "vitest";

import { CORE } from "../src/capability.ts";
import { browserFiles } from "../src/files.ts";
import {
  getEngine,
  getEngineMemoized,
  engineClient,
  getEngineModulesMemoized,
  getG2pMemoized,
  getTaggerMemoized,
  textEngine,
} from "../src/load.ts";
import { memoryStorage } from "../src/run-storage.ts";
import { runUserCode } from "../src/user-code.ts";
import { countingAssets } from "./fixtures/assets.ts";

/** The core files of the engine, by name. */
const CORE_FILES = Object.keys(CORE);

// The page of the player compiles each core file of the engine for its pool workers. A file of the
// list that the engine build did not write stops the page: here it is an error.
test("each core file of the engine component compiles, from one read of each file", { timeout: 30_000 }, async () => {
  const assets = countingAssets();
  await using runStorage = memoryStorage();
  const modules = Object.values(await getEngineModulesMemoized({ assets, runStorage }));
  expect(modules.length).toBe(CORE_FILES.length);
  // The lib of this package has no WebAssembly types: the tag of a compiled module.
  expect(modules.map((module) => Object.prototype.toString.call(module))).toEqual(
    modules.map(() => "[object WebAssembly.Module]"),
  );
  expect(assets.reads.toSorted()).toEqual(CORE_FILES.toSorted());
});

test("the engine of a bag reads each file one time, for all its calls", { timeout: 30_000 }, async () => {
  const assets = countingAssets();
  await using runStorage = memoryStorage();
  const bag = { assets, runStorage };
  const [first, second] = await Promise.all([getEngineMemoized(bag), getEngineMemoized(bag)]);
  expect(await getEngineMemoized(bag)).toBe(first);
  expect(second).toBe(first);
  expect(assets.reads.toSorted()).toEqual(CORE_FILES.toSorted());
});

test("getEngine reads the loaded engine, and before the load it faults with its hint", async () => {
  await using runStorage = memoryStorage();
  const bag = { assets: countingAssets(), runStorage };
  const before = runUserCode(() => getEngine(bag));
  expect(before).toMatchObject({
    _tag: "Left",
    left: {
      message: expect.stringContaining("getEngine"),
      hint: "await getEngineMemoized(capabilities) in the entry first",
    },
  });
  const client = await getEngineMemoized(bag);
  expect(getEngine(bag)).toBe(client);
});

test("two clients of the same modules share no state", { timeout: 30_000 }, async () => {
  await using runStorage = memoryStorage();
  const modules = await getEngineModulesMemoized({ assets: countingAssets(), runStorage });
  const [first, second] = await Promise.all([engineClient(modules, browserFiles), engineClient(modules, browserFiles)]);
  expect(first.engine).not.toBe(second.engine);
  first.engine.setInk("#123456");
  second.engine.setInk("#654321");
  expect(first.engine.ink()).toBe("#123456");
  expect(second.engine.ink()).toBe("#654321");
});

test("a client refuses a value that is not a compiled core module", async () => {
  await expect(engineClient({}, browserFiles)).rejects.toThrow(/has no compiled core module/);
});

/** The model file of the English G2P. */
const ENGLISH = "g2p_en.safetensors";

/** The reads of `assets` that are not a core file of the engine. */
const textReads = (assets: { readonly reads: readonly string[] }): string[] =>
  assets.reads.filter((name) => !CORE_FILES.includes(name));

// The tagger of a language loads on its first use only. A pt-BR repository (or an en repository, whose
// captions need no tagger) never reads the files of the Spanish tagger.
test("the tagger of a language reads its files on its first call only", { timeout: 30_000 }, async () => {
  const assets = countingAssets();
  await using runStorage = memoryStorage();
  const bag = { assets, runStorage };
  const client = await getEngineMemoized(bag);
  expect(textReads(assets)).toEqual([]);
  expect(await getG2pMemoized(bag)).toBe(client);
  const taggers = () => textReads(assets).filter((name) => name.startsWith("tagger_"));
  expect(taggers()).toEqual([]);
  const tagged = await Promise.all([
    getTaggerMemoized(bag, "en"),
    getTaggerMemoized(bag, "pt-br"),
    getTaggerMemoized(bag, "pt-br"),
  ]);
  expect(tagged.every((each) => each === client)).toBe(true);
  await getTaggerMemoized(bag, "pt-br");
  expect(taggers()).toEqual(["tagger_pt.bin"]);
  await Promise.all([getTaggerMemoized(bag, "es"), getTaggerMemoized(bag, "es")]);
  await getTaggerMemoized(bag, "es");
  expect(taggers()).toEqual(["tagger_pt.bin", "tagger_es.bin"]);
});

// A pt-BR or es run that reads no English text reads no file of the English G2P.
test("a pt-BR or es run reads no file of the English G2P", { timeout: 60_000 }, async () => {
  for (const language of ["pt-br", "es"] as const) {
    const assets = countingAssets();
    await using runStorage = memoryStorage();
    const bag = { assets, runStorage };
    await textEngine(bag, language);
    await getTaggerMemoized(bag, language);
    expect(textReads(assets)).toContain(language === "es" ? "tagger_es.bin" : "tagger_pt.bin");
    expect(textReads(assets)).not.toContain(ENGLISH);
  }
});

test("an en run reads the English G2P one time, and no file of a tagger", { timeout: 30_000 }, async () => {
  const assets = countingAssets();
  await using runStorage = memoryStorage();
  const bag = { assets, runStorage };
  await Promise.all([textEngine(bag, "en"), getTaggerMemoized(bag, "en"), getG2pMemoized(bag)]);
  expect(textReads(assets)).toEqual([ENGLISH]);
});

test("a file of a text model that fails to read rejects each call with its error", { timeout: 30_000 }, async () => {
  const failed = "no file of a text model here";
  await using runStorage = memoryStorage();
  const hosted = async () => ({ _tag: "Left" as const, left: failed });
  const bag = { assets: { ...countingAssets(), hosted }, runStorage };
  await expect(getG2pMemoized(bag)).rejects.toThrow(failed);
  await expect(getG2pMemoized(bag)).rejects.toThrow(failed);
  await expect(getTaggerMemoized(bag, "pt-br")).rejects.toThrow(failed);
});
