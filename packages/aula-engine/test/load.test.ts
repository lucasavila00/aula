import { expect, test } from "vitest";

import { CORE } from "../src/core-files.ts";
import { browserFiles } from "../src/files.ts";
import { getEngine, getEngineMemoized, engineClient, getEngineModulesMemoized } from "../src/load.ts";
import { memoryStorage } from "../src/run-storage.ts";
import { runUserCode } from "../src/user-code.ts";
import { countingAssets } from "./fixtures/assets.ts";

/** The core files of the engine, by name. */
const CORE_FILES = Object.keys(CORE);

// The page of the player compiles each core file of the engine for its pool workers. A file of the
// list that the engine build did not write stops the page: here it is an error.
test("each core file of the engine component compiles, from one read of each file", { timeout: 10_000 }, async () => {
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

test("the engine of a bag reads each file one time, for all its calls", { timeout: 10_000 }, async () => {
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

test("two clients of the same modules share no state", { timeout: 10_000 }, async () => {
  await using runStorage = memoryStorage();
  const modules = await getEngineModulesMemoized({ assets: countingAssets(), runStorage });
  const client = () => engineClient(modules, browserFiles);
  const [first, second] = await Promise.all([client(), client()]);
  expect(first.engine).not.toBe(second.engine);
  first.engine.setInk("#123456");
  second.engine.setInk("#654321");
  expect(first.engine.ink()).toBe("#123456");
  expect(second.engine.ink()).toBe("#654321");
});

test("a client refuses a value that is not a compiled core module", async () => {
  await expect(engineClient({}, browserFiles)).rejects.toThrow(/has no compiled core module/);
});
