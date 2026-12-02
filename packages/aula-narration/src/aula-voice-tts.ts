// The model of the aula-voice narrator: its weight file on aula's engine (`tts` of @beff/aula:
// crates/aula-tts in the engine's WebAssembly component). The browser's worker (aula-app's
// narrator-worker.ts) and the CLI (`createAulaVoice` of node.ts) use it, so both give the same
// audio, token lengths and word times. The test of the same word times
// (`packages/dev-scripts/same-times.test.ts`) checks it.

import { loadEngine, tts } from "@beff/aula/run";

import type { AulaVoiceModel } from "./aula-voice.ts";

/** The options of a call: the voice and the speed. */
const options = (voice: number, speed: number) => ({ voice, speed });

/** The model of the weight file `weights` (the student's `.avw`). It loads the engine first. */
export async function aulaVoiceModel(weights: Uint8Array): Promise<AulaVoiceModel> {
  await loadEngine();
  const model = tts.TtsModel.load(weights);
  return {
    speak: (ids, voice, speed) => model.speak(Uint32Array.from(ids), options(voice, speed)),
    durations: (ids, voice, speed) => model.durations(Uint32Array.from(ids), options(voice, speed)),
  };
}
