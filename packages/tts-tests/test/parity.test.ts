// Parity tests of the two builds of the narrator engine, with random weights (in CI):
//   parity     must give the bytes of the reference: ONNX Runtime Web 1.31.1, one WASM thread, graph
//              optimizations disabled. Here the reference is src/reference.ts, a plain copy of ONNX
//              Runtime's arithmetic for the encoder, the duration logits and the durations. With the
//              model files, scripts/compare.ts compares the audio with ONNX Runtime Web itself.
//   optimized  may break parity for speed, where the owner agrees (the FFT in the inverse STFT).
//              Its durations must equal the parity build's; its audio must stay within
//              TOLERANCE of the parity build's.
import { expect, test } from "vitest";

import { difference, integers, randomWeights, sha256 } from "../src/fixtures.ts";
import { load, options } from "../src/narrator.ts";
import { durations, encoderAndLogits, musl, weightsFrom } from "../src/reference.ts";

/** How far the optimized build may be from the parity build (audio against audio, the same durations). */
const TOLERANCE = { snr: 100, maxAbs: 1e-5 };

/** Fixed inputs: lengths 1, 2, 5, 17, 37 and 70, ids over the whole table, some speeds. */
function inputs(): { ids: number[]; speed: number }[] {
  const n = integers(22);
  const speeds = [1, 0.9, 1.3, 1, 0.5, 2];
  return [1, 2, 5, 17, 37, 70].map((length, i) => {
    return { ids: Array.from({ length }, () => n(178)), speed: speeds[i] ?? 1 };
  });
}

const weights = (): ArrayBuffer => randomWeights({ durationBias: Math.log1p(3) });

test(
  "the optimized build has the parity build's durations, and its audio within the tolerance",
  { timeout: 60_000 },
  () => {
    const optimized = load(new Uint8Array(weights()));
    optimized.setParity(false);
    const parity = load(new Uint8Array(weights()));
    parity.setParity(true);
    for (const input of inputs()) {
      const o = options({ speed: input.speed });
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

test("the parity build's encoder, logits and durations are ONNX Runtime's bytes (reference copy)", () => {
  const file = weights();
  const reference = weightsFrom(file);
  const narrator = load(new Uint8Array(file));
  narrator.setParity(true);
  for (const input of inputs()) {
    const expected = encoderAndLogits(reference, musl, input.ids, 0);
    const ids = Uint32Array.from(input.ids);
    const out = narrator.durations(ids, options({ voice: 0, speed: input.speed }));
    expect(Array.from(out)).toEqual(durations(expected.logits, input.speed));
    const stages = narrator.encode(ids, options({ voice: 0 }));
    expect(sha256(stages.logits)).toBe(sha256(expected.logits));
    expect(sha256(stages.encoder)).toBe(sha256(expected.encoder));
  }
});
