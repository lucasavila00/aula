// The narrator engine of the aula component (crates/aula-tts, the `tts` export of aula-wasm), for
// the tests and the scripts: a load from bytes, the options of one call with their defaults, and
// the error message of a failed call. The engine must be loaded first (`loadEngine()`).
import { tts } from "@beff/aula/run";

import type { Kind } from "./format.ts";

/** A loaded model. */
export type TtsModel = ReturnType<typeof tts.TtsModel.load>;

/** The options of one call, with plain arrays; each one has a default (`call`). */
export interface Call {
  stress?: readonly number[] | undefined;
  voice?: number | undefined;
  speed?: number | undefined;
  pitchShift?: number | undefined;
  pitchRange?: number | undefined;
  seed?: number | undefined;
  durations?: readonly number[] | undefined;
  noise?: Float32Array | undefined;
}

/** A model from its weight file. */
export function load(weights: Uint8Array): TtsModel {
  return tts.TtsModel.load(weights);
}

/** The options of the component for `c`: the default voice, speed 1, pitch shift 0, pitch range 1, seed 0. */
export function options(c: Call = {}): Parameters<TtsModel["speak"]>[1] {
  return {
    ...(c.stress === undefined ? {} : { stress: Uint8Array.from(c.stress) }),
    ...(c.voice === undefined ? {} : { voice: c.voice }),
    speed: c.speed ?? 1,
    pitchShift: c.pitchShift ?? 0,
    pitchRange: c.pitchRange ?? 1,
    seed: c.seed ?? 0,
    ...(c.durations === undefined ? {} : { durations: Uint32Array.from(c.durations) }),
    ...(c.noise === undefined ? {} : { noise: c.noise }),
  };
}

/** SHA-256 of the output of the optimized build on the fixed inputs of test/adversarial.test.ts.
 * Any change of an output byte changes them. If a change of the engine is meant to change the
 * output, check it against ONNX Runtime first (scripts/compare.ts), then write the new hashes here.
 * crates/aula-tts has the same hashes (its native build gives the same bytes). */
export const GOLDEN: Readonly<Record<Kind, { durations: string; audio: string }>> = {
  "tiny-voca": {
    durations: "d48f88fde4d1b683144c84006a932c3ef82498c198168e3aa9d47d5fa98d1125",
    audio: "e8b2fe8d6d06b24b45439ee1ed5e83a52f7f7475be4920d34ec1498f30683795",
  },
  student: {
    durations: "36adfec4f5d3dc52f8356928c2d2aa60d5043f79a92c86199853dfd0ba8684ed",
    audio: "c75813e325606cad69e2fefebe4f8e37d72e0a4a53e971213b71c23f53fd89d7",
  },
};
