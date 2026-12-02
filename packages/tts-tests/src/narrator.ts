// The narrator engine of the aula component (crates/aula-tts, the `tts` export of aula-wasm), for
// the tests and the scripts: a load from bytes, the options of one call with their defaults, and
// the error message of a failed call. The engine must be loaded first (`loadEngine()`).
import { tts } from "@beff/aula/run";

/** A loaded model. */
export type Model = ReturnType<typeof tts.TtsModel.load>;

/** The options of one call, with plain arrays; each one has a default (`options`). */
export interface Call {
  voice?: number | undefined;
  speed?: number | undefined;
  durations?: readonly number[] | undefined;
}

/** A model from its weight file. */
export function load(weights: Uint8Array): Model {
  return tts.TtsModel.load(weights);
}

/** The options of the component for `c`: the default voice, speed 1. */
export function options(c: Call = {}): Parameters<Model["speak"]>[1] {
  return {
    ...(c.voice === undefined ? {} : { voice: c.voice }),
    speed: c.speed ?? 1,
    ...(c.durations === undefined ? {} : { durations: Uint32Array.from(c.durations) }),
  };
}

/** SHA-256 of the output of the optimized build on the fixed inputs of test/adversarial.test.ts.
 * Any change of an output byte changes them. If a change of the engine is meant to change the
 * output, check it against ONNX Runtime first (scripts/compare.ts), then write the new hashes here.
 * crates/aula-tts has the same hashes (its native build gives the same bytes). */
export const GOLDEN: Readonly<{ durations: string; audio: string }> = {
  durations: "36adfec4f5d3dc52f8356928c2d2aa60d5043f79a92c86199853dfd0ba8684ed",
  audio: "c75813e325606cad69e2fefebe4f8e37d72e0a4a53e971213b71c23f53fd89d7",
};
