// The model of tiny-voca: its weight file on aula's engine (`tts` of @beff/aula: crates/aula-tts in
// the engine's WebAssembly component). The browser's worker (aula-app's tiny-voca-worker.ts) and the
// CLI (`createTinyVoca` of node.ts) use it, so both give the same audio, token lengths and word
// times. The test of the same word times (`packages/dev-scripts/same-times.test.ts`) checks it.

import { loadEngine, tts } from "@beff/aula/run";

import type { TinyVocaModel } from "./tiny-voca.ts";

/** The options of a call: the pitch as the model gives it, and the noise of the source from a
 * fixed seed. */
const options = (stress: readonly number[], voice: number, speed: number) => ({
  stress: Uint8Array.from(stress),
  voice,
  speed,
  pitchShift: 0,
  pitchRange: 1,
  seed: 0,
});

/** The model of the weight file `weights` (tiny-voca.avw). It loads the engine first. */
export async function tinyVocaModel(weights: Uint8Array): Promise<TinyVocaModel> {
  await loadEngine();
  const model = tts.TtsModel.load(weights);
  return {
    speak: (ids, stress, voice, speed) => model.speak(Uint32Array.from(ids), options(stress, voice, speed)),
    durations: (ids, stress, voice, speed) => model.durations(Uint32Array.from(ids), options(stress, voice, speed)),
  };
}
