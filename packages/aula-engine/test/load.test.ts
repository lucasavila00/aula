import { expect, test } from "vitest";

import { CORE } from "../src/core-files.ts";
import { getEngine, getEngineMemoized } from "../src/load.ts";
import { memoryStorage } from "../src/run-storage.ts";
import { runUserCode } from "../src/user-code.ts";
import { countingAssets } from "./fixtures/assets.ts";

/** The core files of the engine, by name. */
const CORE_FILES = Object.keys(CORE);

// The page of the player compiles each core file of the engine. A file of the list that the engine build did not write
// stops the page: here it is an error.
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

test("the engines of two bags share no state", { timeout: 10_000 }, async () => {
  const assets = countingAssets();
  await using oneStorage = memoryStorage();
  await using otherStorage = memoryStorage();
  const [first, second] = await Promise.all([
    getEngineMemoized({ assets, runStorage: oneStorage }),
    getEngineMemoized({ assets, runStorage: otherStorage }),
  ]);
  expect(first.engine).not.toBe(second.engine);
  first.engine.setInk("#123456");
  second.engine.setInk("#654321");
  expect(first.engine.ink()).toBe("#123456");
  expect(second.engine.ink()).toBe("#654321");
});

test("the load refuses a file that is not a compiled core module", async () => {
  await using runStorage = memoryStorage();
  const bag = { assets: { wasm: async () => ({}) }, runStorage };
  await expect(getEngineMemoized(bag)).rejects.toThrow(/has no compiled core module/);
});
