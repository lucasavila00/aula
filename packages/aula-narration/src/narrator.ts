// The aula-voice narrator of one thread, with no platform in it: the model loads from the bytes of
// its weight file on the first cue. The CLI (`aulaVoice` of node.ts: the weight file from the model
// cache) and the player's worker pool (aula-app's src/pool/pool-worker.ts: the bytes that the page
// downloaded) make their narrator here, so a cue gives the same bytes in Node and in the browser.

import type { Capabilities } from "@beff/diy";
import type { Either } from "@beff/aula-core/errors";
import { initG2p } from "@beff/aula-core/run";

import {
  type AulaVoiceParts,
  type NoSpokenKind,
  speakAulaVoice,
  timeAulaVoice,
  type Timing,
  tryTimeAulaVoice,
} from "./aula-voice.ts";
import { britishPhonemizer } from "./phonemize.ts";
import type { RunStorageCapability } from "./run-storage.ts";
import type { Speech } from "./tokens.ts";
import { KOKORO_VOCAB } from "./vocab.ts";

/** The phonemizer of the narrator and of the token path: misaki, in the engine, with Kokoro's
 * token table. */
export const phonemize = britishPhonemizer(new Set(KOKORO_VOCAB.keys()));

/** aula-voice: the speech of a text, and its clock with no audio. */
export interface AulaVoice {
  /** The audio and the word times of `words` (the words of a cue, `ScriptCue.words`). */
  speak(words: readonly string[]): Promise<Speech>;
  /** The word times and the length of `words`, with no audio: the clock of `speak`. */
  time(words: readonly string[]): Promise<Timing>;
  /** Like `time`, as an Either: `Left` when the cue has no phonemes or no spoken sound. `aula
   * check` branches on this so it can report `cue-no-spoken` without a catch. Pass diy
   * `runStorage` so G2P of the same cue text can reuse a pure in-memory value. */
  tryTime(
    capabilities: Capabilities<RunStorageCapability>,
    words: readonly string[],
  ): Promise<Either<NoSpokenKind, Timing>>;
}

/** aula-voice on aula's engine (aula-tts), with the weight file that `weights` gives. The model
 * loads on the first text; its import loads only then. */
export function narratorOf(weights: () => Promise<Uint8Array>): AulaVoice {
  let loading: Promise<AulaVoiceParts> | null = null;
  const parts = (): Promise<AulaVoiceParts> =>
    (loading ??= (async () => {
      const { aulaVoiceModel } = await import("./aula-voice-tts.ts");
      // `tryTime` reads the G2P of the cue from the engine: its data loads with the model.
      await initG2p();
      return { model: await aulaVoiceModel(await weights()), phonemize };
    })());
  return {
    speak: async (words) => speakAulaVoice(await parts(), words),
    time: async (words) => timeAulaVoice(await parts(), words),
    tryTime: async (runStorage, words) => tryTimeAulaVoice(runStorage, await parts(), words),
  };
}
