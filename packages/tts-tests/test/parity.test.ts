// Parity tests of the two builds of the narrator engine, with random weights (in CI):
//   parity     must give the bytes of the reference: ONNX Runtime Web 1.31.1, one WASM thread, graph
//              optimizations disabled. Here the reference is src/reference.ts, a plain copy of ONNX
//              Runtime's arithmetic for the encoder, the duration logits and the durations. With the
//              model files, scripts/compare.ts compares the audio with ONNX Runtime Web itself.
//   optimized  may break parity for speed, where the owner agrees (the FFT in the STFT and the
//              inverse STFT). Its durations must equal the parity build's; its audio must stay within
//              TOLERANCE of the parity build's.
import { expect, test } from "vitest";

import type { Kind } from "../src/format.ts";
import { difference, integers, randomWeights, sha256 } from "../src/fixtures.ts";
import { load, options } from "../src/narrator.ts";
import { durations, encoderAndLogits, musl, weightsFrom } from "../src/reference.ts";

/** How far the optimized build may be from the parity build (audio against audio, the same durations). */
const TOLERANCE: Readonly<Record<Kind, { snr: number; maxAbs: number }>> = {
  "tiny-voca": { snr: 40, maxAbs: 3e-2 },
  student: { snr: 100, maxAbs: 1e-5 },
};

/** Fixed inputs: lengths 1, 2, 5, 17, 37 and 70, ids over the whole table, some speeds. */
function inputs(kind: Kind): { ids: number[]; stress: number[]; speed: number }[] {
  const n = integers(kind === "tiny-voca" ? 21 : 22);
  const vocab = kind === "tiny-voca" ? 76 : 178;
  const speeds = [1, 0.9, 1.3, 1, 0.5, 2];
  return [1, 2, 5, 17, 37, 70].map((length, i) => {
    const ids = Array.from({ length }, () => n(vocab));
    return { ids, stress: ids.map(() => n(3)), speed: speeds[i] ?? 1 };
  });
}

const weightsOf = (kind: Kind): ArrayBuffer => randomWeights(kind, { durationBias: Math.log1p(3) });

for (const kind of ["tiny-voca", "student"] as const) {
  test(
    `${kind}: the optimized build has the parity build's durations, and its audio within the tolerance`,
    { timeout: 60_000 },
    () => {
      const optimized = load(new Uint8Array(weightsOf(kind)));
      optimized.setParity(false);
      const parity = load(new Uint8Array(weightsOf(kind)));
      parity.setParity(true);
      for (const input of inputs(kind)) {
        const o = options({ stress: kind === "tiny-voca" ? input.stress : undefined, speed: input.speed, seed: 5 });
        const a = optimized.speak(Uint32Array.from(input.ids), o);
        const b = parity.speak(Uint32Array.from(input.ids), o);
        expect(a.durations).toEqual(b.durations);
        if (sha256(a.audio) === sha256(b.audio)) continue;
        const d = difference(a.audio, b.audio);
        expect(d.snr, `${String(input.ids.length)} tokens`).toBeGreaterThanOrEqual(TOLERANCE[kind].snr);
        expect(d.maxAbs, `${String(input.ids.length)} tokens`).toBeLessThanOrEqual(TOLERANCE[kind].maxAbs);
      }
    },
  );

  test(`${kind}: the parity build's encoder, logits and durations are ONNX Runtime's bytes (reference copy)`, () => {
    const file = weightsOf(kind);
    const weights = weightsFrom(file);
    const narrator = load(new Uint8Array(file));
    narrator.setParity(true);
    for (const input of inputs(kind)) {
      const stress = kind === "tiny-voca" ? input.stress : undefined;
      const voice = kind === "tiny-voca" ? 1 : 0;
      const expected = encoderAndLogits(weights, musl, input.ids, input.stress, voice);
      const ids = Uint32Array.from(input.ids);
      const out = narrator.durations(ids, options({ stress, voice, speed: input.speed }));
      expect(Array.from(out)).toEqual(durations(weights, input.ids, expected.logits, input.speed));
      const stages = narrator.encode(ids, options({ stress, voice }));
      expect(sha256(stages.logits)).toBe(sha256(expected.logits));
      expect(sha256(stages.encoder)).toBe(sha256(expected.encoder));
    }
  });
}
