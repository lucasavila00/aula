// The parity build of the narrator engine, with random weights, against ONNX Runtime's arithmetic: it must
// give the bytes of ONNX Runtime Web 1.31.1, one WASM thread, graph optimizations disabled. Here the
// reference is src/reference.ts, a plain copy of ONNX Runtime's arithmetic for the encoder and the
// durations. With the model files, scripts/compare.ts compares the audio with ONNX Runtime Web itself.
// The tests of crates/aula-voice-tts compare the optimized build with the parity build.
import { videoRun } from "@beff/aula";
import { expect, test } from "vitest";

import { integers, randomWeights, sha256 } from "../src/fixtures.ts";
import { load, options } from "../src/narrator.ts";
import { durations, encoder, musl, weightsFrom } from "../src/reference.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

/** Fixed inputs: lengths 1, 2, 5, 17, 37 and 70, ids over the whole table. */
function inputs(): { ids: number[] }[] {
  const n = integers(22);
  return [1, 2, 5, 17, 37, 70].map((length) => ({ ids: Array.from({ length }, () => n(178)) }));
}

const weights = (): ArrayBuffer => randomWeights({ durationBias: Math.log1p(3) });

test("the parity build's encoder and durations are ONNX Runtime's bytes (reference copy)", async () => {
  await using _run = await videoRun(await pageEngine());
  const file = weights();
  const reference = weightsFrom(file);
  const narrator = load(tested, new Uint8Array(file));
  narrator.setParity(true);
  for (const input of inputs()) {
    const ids = Uint32Array.from(input.ids);
    const stages = narrator.encode(ids, options({ voice: 0 }));
    expect(sha256(stages.encoder)).toBe(sha256(encoder(reference, musl, input.ids, 0, () => {})));
    const out = narrator.durations(ids, options({ voice: 0 }));
    expect(Array.from(out)).toEqual(durations(Float32Array.from(stages.logits), 1));
  }
});
