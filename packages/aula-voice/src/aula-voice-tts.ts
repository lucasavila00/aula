// The model of the aula-voice narrator: its weight file on aula's engine (`tts` of the engine:
// crates/aula-voice-tts in the engine's WebAssembly component). The browser's worker and the CLI
// load it here, so both give the same audio and word times. The engine speaks a cue in one call:
// the G2P of the language, the batches, the model, the word times and the pace. The test of the
// same word times (`packages/dev-scripts/test/same-times.test.ts`) checks it.

import type { NarrationLanguage } from "@beff/aula";
import { type Either, type EngineClient, setNarrationLanguage } from "aula-engine";

import type { NoSpokenKind, Timing } from "./aula-voice.ts";
import { cueText, type SentencePace, type Speech } from "./narrator.ts";

/** A loaded aula-voice model. */
export type AulaVoiceModel = ReturnType<EngineClient["tts"]["TtsModel"]["load"]>;

/** The samples a second of the speech of aula-voice. */
const SAMPLE_RATE = 24_000;

/** The model of the weight file `weights` (the `.avw` file of a language) on `engine`. */
export function aulaVoiceModel(engine: EngineClient, weights: Uint8Array): AulaVoiceModel {
  return engine.tts.TtsModel.load(weights);
}

/** The speech of `words` (the words of a cue) in `language` at the pace `pace`, in one engine
 * call. A cue with no phonemes or no spoken sound is a `Left`. */
export function speakCue(
  engine: EngineClient,
  model: AulaVoiceModel,
  language: NarrationLanguage,
  words: readonly string[],
  pace: SentencePace,
): Either<NoSpokenKind, Speech> {
  setNarrationLanguage(engine, language);
  const spoken = model.speakCue(cueText(words, pace), []);
  if (spoken.tag === "err") return { _tag: "Left", left: spoken.val };
  const { samples, clock } = spoken.val;
  return {
    _tag: "Right",
    right: {
      samples,
      sampleRate: SAMPLE_RATE,
      words: [...(clock.words ?? [])],
      sentences: [...(clock.sentences ?? [])],
      sounds: [...(clock.sounds ?? [])],
      ...(clock.spoken == null ? {} : { spoken: clock.spoken }),
    },
  };
}

/** The predicted clock of `words` in `language` at the pace `pace` (the duration predictor alone:
 * no sound), with the G2P of the cue for the notes of `aula check`. A cue with no phonemes or no
 * spoken sound is a `Left`. */
export function timeCue(
  engine: EngineClient,
  model: AulaVoiceModel,
  language: NarrationLanguage,
  words: readonly string[],
  pace: SentencePace,
): Either<NoSpokenKind, Timing> {
  setNarrationLanguage(engine, language);
  const timed = model.timeCue(cueText(words, pace), []);
  if (timed.tag === "err") return { _tag: "Left", left: timed.val };
  const { clock, phonemes } = timed.val;
  return {
    _tag: "Right",
    right: {
      samples: clock.samples,
      sampleRate: SAMPLE_RATE,
      words: [...(clock.words ?? [])],
      sentences: [...(clock.sentences ?? [])],
      sounds: [...(clock.sounds ?? [])],
      ...(clock.spoken == null ? {} : { spoken: clock.spoken }),
      cue: { phonemes: phonemes.phonemes, alone: phonemes.alone, unknowns: phonemes.unknowns },
    },
  };
}
