// Parity tests of the two builds of the narrator engine, with random weights (in CI):
//   parity     must give the bytes of the reference: ONNX Runtime Web 1.31.1, one WASM thread, graph
//              optimizations disabled. Here the reference is src/reference.ts, a plain copy of ONNX
//              Runtime's arithmetic for the encoder, the duration logits and the durations. With the
//              model files, scripts/compare.ts compares the audio with ONNX Runtime Web itself.
//   optimized  may break parity for speed, where the owner agrees (the FFT in the inverse STFT).
//              Its durations must equal the parity build's; its audio must stay within
//              TOLERANCE of the parity build's.
import { videoRun } from "@beff/aula";
import { expect, test } from "vitest";

import { difference, integers, randomWeights, sha256 } from "../src/fixtures.ts";
import { load, options } from "../src/narrator.ts";
import { durations, encoderAndLogits, musl, weightsFrom } from "../src/reference.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

/** How far the optimized build may be from the parity build (audio against audio, the same durations). */
const TOLERANCE = { snr: 100, maxAbs: 1e-5 };

/** Fixed inputs: lengths 1, 2, 5, 17, 37 and 70, ids over the whole table. */
function inputs(): { ids: number[] }[] {
  const n = integers(22);
  return [1, 2, 5, 17, 37, 70].map((length) => ({ ids: Array.from({ length }, () => n(178)) }));
}

const weights = (): ArrayBuffer => randomWeights({ durationBias: Math.log1p(3) });

test(
  "the optimized build has the parity build's durations, and its audio within the tolerance",
  { timeout: 60_000 },
  async () => {
    await using _run = await videoRun(await pageEngine());
    const optimized = load(tested, new Uint8Array(weights()));
    optimized.setParity(false);
    const parity = load(tested, new Uint8Array(weights()));
    parity.setParity(true);
    for (const input of inputs()) {
      const o = options({});
      const a = optimized.speak(Uint32Array.from(input.ids), o);
      const b = parity.speak(Uint32Array.from(input.ids), o);
      expect(a.durations).toEqual(b.durations);
      if (sha256(a.audio) === sha256(b.audio)) continue;
      const d = difference(a.audio, b.audio);
      expect(d.snr, `${String(input.ids.length)} tokens`).toBeGreaterThanOrEqual(TOLERANCE.snr);
      expect(d.maxAbs, `${String(input.ids.length)} tokens`).toBeLessThanOrEqual(TOLERANCE.maxAbs);
    }
  },
);

test("the parity build's encoder, logits and durations are ONNX Runtime's bytes (reference copy)", async () => {
  await using _run = await videoRun(await pageEngine());
  const file = weights();
  const reference = weightsFrom(file);
  const narrator = load(tested, new Uint8Array(file));
  narrator.setParity(true);
  for (const input of inputs()) {
    const expected = encoderAndLogits(reference, musl, input.ids, 0, () => {});
    const ids = Uint32Array.from(input.ids);
    const out = narrator.durations(ids, options({ voice: 0 }));
    expect(Array.from(out)).toEqual(durations(expected.logits, 1));
    const stages = narrator.encode(ids, options({ voice: 0 }));
    expect(sha256(stages.logits)).toBe(sha256(expected.logits));
    expect(sha256(stages.encoder)).toBe(sha256(expected.encoder));
  }
});

test("the model always gets speed 1: the durations are the graph's durations at speed 1", async () => {
  await using _run = await videoRun(await pageEngine());
  // About 8 frames a token, so that another speed changes some durations.
  const file = randomWeights({ durationBias: Math.log1p(8) });
  const reference = weightsFrom(file);
  const narrator = load(tested, new Uint8Array(file));
  narrator.setParity(true);
  const ids = Array.from({ length: 40 }, (_, i) => 1 + i);
  const { logits } = encoderAndLogits(reference, musl, ids, 0, () => {});
  const ours = Array.from(narrator.durations(Uint32Array.from(ids), options({})));
  expect(ours).toEqual(durations(logits, 1));
  expect(Array.from(narrator.speak(Uint32Array.from(ids), options({})).durations)).toEqual(ours);
  // A speed of 0.9, as the headings had before (issue #527), gives other durations.
  expect(ours).not.toEqual(durations(logits, 0.9));
});
