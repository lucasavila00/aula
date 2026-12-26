// The speech and the predicted time of a cue from its sentences (docs/adr/59-speech-is-one-sentence.md).
// A voice makes one sentence; the engine puts the sentences of a cue one after the other, with the
// pause of the cue between them (`joinSpeech`, `joinTimes`).

import type { Capabilities } from "@beff/diy";
import {
  type CueSpeech,
  getEngine,
  type RunStorageCapability,
  type ScriptCue,
  type Sentence,
  type TimedSpeech,
  type UnclearWord,
} from "aula-engine";

import type { Narrator } from "./narrator.ts";

/** The text of a cue: its words, its plain words and the first word of each sentence. */
export type CueText = Pick<ScriptCue, "words" | "plain" | "sentences">;
/** The text of a cue, with the seconds from the last sound of a sentence to the first sound of the next. */
export type PacedCue = CueText & Pick<ScriptCue, "sentencePause">;

/** The speech of a cue: mono samples at `sampleRate`, their length in seconds, and the sample where each
 * word and the samples of each sentence start. A wait for the first word of a sentence goes at the start
 * of the samples of the sentence. */
export type Speech = CueSpeech;

/** The clock of a cue with no audio. An estimate has no words. */
export interface Timing {
  samples: number;
  sampleRate: number;
  words?: Uint32Array | null | undefined;
  sentences?: Uint32Array | null | undefined;
  /** The number of words that the narrator speaks: a number is its words. */
  spoken?: number | null | undefined;
  /** The words that the G2P guesses, for the notes of `aula check`. */
  guesses?: readonly UnclearWord[] | null | undefined;
  /** What the voice speaks of each sentence and how long, and the samples of silence between two of them. */
  speech?: readonly TimedSpeech[] | null | undefined;
  gap?: number | null | undefined;
}

/** The sentences of `cue`: all that a voice gets. */
export const cueSentences = (capabilities: Capabilities<RunStorageCapability>, cue: CueText): Sentence[] =>
  getEngine(capabilities).tts.cueSentences(cue.words, cue.plain, cue.sentences);

/** The speech of `cue`, whose sentences `speak` gives. */
export async function cueSpeech(
  capabilities: Capabilities<RunStorageCapability>,
  cue: PacedCue,
  speak: Narrator["speak"],
): Promise<Speech> {
  const sentences = await Promise.all(cueSentences(capabilities, cue).map(speak));
  return getEngine(capabilities).tts.joinSpeech(sentences, cue.sentencePause);
}

/** The predicted time of `cue`, or null when a sentence of it has nothing to say. `predict` gives the time
 * of each sentence. */
export async function cueTime(
  capabilities: Capabilities<RunStorageCapability>,
  cue: PacedCue,
  predict: Narrator["predict"],
): Promise<Timing | null | undefined> {
  const times = await Promise.all(cueSentences(capabilities, cue).map(predict));
  const time = getEngine(capabilities).tts.joinTimes(times, cue.sentencePause);
  return time.tag === "no-speech" ? null : time.val;
}
