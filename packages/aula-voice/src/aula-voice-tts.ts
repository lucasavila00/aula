// The model of the aula-voice narrator: its weight file on aula's engine (`tts` of the engine:
// crates/aula-voice-tts in the engine's WebAssembly component). The browser's worker and the CLI
// load it here, so both give the same audio and word times. The engine speaks a cue in one call:
// the G2P of the language, the token ids, the model, the word times and the pace. The test of the
// same word times (`packages/dev-scripts/test/same-times.test.ts`) checks it.

import type { NarrationLanguage } from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import { type Either, type EngineClient, getEngine, type RunStorageCapability } from "aula-engine";

import type { SpeechTiming, NoSpokenKind } from "./aula-voice.ts";
import { cueText, type SentencePace, type Speech } from "./narrator.ts";

/** A loaded aula-voice model. */
export type AulaVoiceModel = ReturnType<EngineClient["tts"]["TtsModel"]["load"]>;

/** The model of the weight file `weights` (the `.avw` file of a language) on the engine of the open run. */
export function aulaVoiceModel(capabilities: Capabilities<RunStorageCapability>, weights: Uint8Array): AulaVoiceModel {
  return getEngine(capabilities).tts.TtsModel.load(weights);
}

/** The speech of `words` (the words of a cue) in `language` at the pace `pace`, in one engine
 * call, at `sampleRate` (the catalog's). A cue with no phonemes or no spoken sound is a `Left`. */
export function speakCue(
  model: AulaVoiceModel,
  sampleRate: number,
  language: NarrationLanguage,
  words: readonly string[],
  pace: SentencePace,
): Either<NoSpokenKind, Speech> {
  const spoken = model.speakCue(cueText(words, pace), language, []);
  if (spoken.tag === "err") return { _tag: "Left", left: spoken.val };
  const { samples, seconds, clock } = spoken.val;
  return {
    _tag: "Right",
    right: {
      samples,
      sampleRate,
      seconds,
      words: clock.words,
      sentences: clock.sentences,
      sounds: clock.sounds,
      ...(clock.spoken == null ? {} : { spoken: clock.spoken }),
    },
  };
}

/** The predicted clock of `words` in `language` at the pace `pace` (the duration predictor alone:
 * no sound), with the G2P of the cue for the notes of `aula check`. A cue with no phonemes or no
 * spoken sound is a `no-speech`. */
export function timeCue(
  model: AulaVoiceModel,
  sampleRate: number,
  language: NarrationLanguage,
  words: readonly string[],
  pace: SentencePace,
): SpeechTiming {
  const timed = model.timeCue(cueText(words, pace), language, []);
  if (timed.tag === "err") return { tag: "no-speech", val: timed.val };
  const { clock, phonemes } = timed.val;
  return {
    tag: "timing",
    val: {
      samples: clock.samples,
      sampleRate,
      words: clock.words,
      sentences: clock.sentences,
      sounds: clock.sounds,
      ...(clock.spoken == null ? {} : { spoken: clock.spoken }),
      cue: { phonemes: phonemes.phonemes, alone: phonemes.alone, guesses: phonemes.guesses },
    },
  };
}
