// The narrator engine in the WebAssembly of the aula component, with random weights (no model files): one golden
// hash and one bad input. The tests of crates/aula-voice-tts (src/tests.rs) have the other cases.
import { videoRun } from "@beff/aula";
import { expect, test } from "vitest";

import { randomWeights, sha256 } from "../src/fixtures.ts";
import { GOLDEN, load, options } from "../src/narrator.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

const IDS = Uint32Array.of(1, 20, 31, 44, 52, 60, 3, 18, 2);

test("the WebAssembly gives the golden hashes, and a bad input is a clear error", async () => {
  await using _run = await videoRun(await pageEngine());
  const narrator = load(tested, new Uint8Array(randomWeights({ durationBias: Math.log1p(4) })));
  const golden = (): void => {
    const out = narrator.speak(IDS, options({}));
    expect({ durations: sha256(out.durations), audio: sha256(out.audio) }).toEqual(GOLDEN);
  };
  golden();
  const memory = narrator.memoryBytes();
  // The sum of these durations is more than a 32-bit number.
  const durations = [2 ** 32 - 1, 2 ** 32 - 1];
  expect(() => narrator.speak(Uint32Array.of(1, 2), options({ durations }))).toThrow(/too many frames/);
  // The failed call changes nothing, and the memory does not grow on the same input.
  golden();
  expect(narrator.memoryBytes()).toBe(memory);
});
