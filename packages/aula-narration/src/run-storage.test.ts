import { expect, test } from "vitest";

import { getOrCompute, InMemoryRunStorage, runStorageCapabilities } from "./run-storage.ts";

test("getOrCompute runs the function once for the same id", () => {
  const runStorage = new InMemoryRunStorage();
  let calls = 0;
  const first = getOrCompute(runStorage.cuePhonemes, "a", () => {
    calls += 1;
    return {
      spoken: "a",
      phonemes: "a",
      unknowns: [],
      alonePhonemes: ["a"],
    };
  });
  const second = getOrCompute(runStorage.cuePhonemes, "a", () => {
    calls += 1;
    return {
      spoken: "b",
      phonemes: "b",
      unknowns: [],
      alonePhonemes: ["b"],
    };
  });
  expect(first.spoken).toBe("a");
  expect(second.spoken).toBe("a");
  expect(calls).toBe(1);
});

test("cuePhonemes and filteredCue stay separate", () => {
  const runStorage = new InMemoryRunStorage();
  getOrCompute(runStorage.cuePhonemes, "a", () => ({
    spoken: "a",
    phonemes: "a",
    unknowns: [],
    alonePhonemes: ["a"],
  }));
  getOrCompute(runStorage.filteredCue, "a", () => ({ cue: "x", alone: ["x"] }));
  expect(runStorage.cuePhonemes.get("a")?.spoken).toBe("a");
  expect(runStorage.filteredCue.get("a")?.cue).toBe("x");
});

test("clear drops values so the next run starts empty", () => {
  const runStorage = new InMemoryRunStorage();
  getOrCompute(runStorage.cuePhonemes, "a", () => ({
    spoken: "a",
    phonemes: "a",
    unknowns: [],
    alonePhonemes: ["a"],
  }));
  runStorage.clear();
  let calls = 0;
  expect(
    getOrCompute(runStorage.cuePhonemes, "a", () => {
      calls += 1;
      return {
        spoken: "b",
        phonemes: "b",
        unknowns: [],
        alonePhonemes: ["b"],
      };
    }).spoken,
  ).toBe("b");
  expect(calls).toBe(1);
  expect(runStorage.filteredCue.size).toBe(0);
});

test("two InMemoryRunStorage instances do not share values", () => {
  const left = new InMemoryRunStorage();
  const right = new InMemoryRunStorage();
  getOrCompute(left.cuePhonemes, "a", () => ({
    spoken: "left",
    phonemes: "l",
    unknowns: [],
    alonePhonemes: ["l"],
  }));
  expect(
    getOrCompute(right.cuePhonemes, "a", () => ({
      spoken: "right",
      phonemes: "r",
      unknowns: [],
      alonePhonemes: ["r"],
    })).spoken,
  ).toBe("right");
  expect(left.cuePhonemes.get("a")?.spoken).toBe("left");
});

test("runStorageCapabilities exposes the service on the diy bag", () => {
  const runStorage = new InMemoryRunStorage();
  const capabilities = runStorageCapabilities(runStorage);
  expect(capabilities.runStorage).toBe(runStorage);
});
