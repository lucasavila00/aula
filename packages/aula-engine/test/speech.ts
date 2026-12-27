// The narration of a chapter from the speech of its sentences, for the tests. A person's narration is made in Rust
// (crates/aula-narration).
import type { Capabilities } from "@beff/diy";

import {
  chapterNarration,
  type CueSpeech,
  getEngine,
  type Narration,
  type RunStorageCapability,
  type ScriptCue,
  type Sentence,
  type SentenceSpeech,
} from "../src/index.ts";

/** Gives the audio and the word times of a sentence. */
export type Speak = (sentence: Sentence) => Promise<SentenceSpeech>;

/** The narration of a chapter and the speech of each of its cues. */
export interface NarratedChapter {
  speeches: readonly CueSpeech[];
  narration: Narration;
}

/** What a voice reads of a cue: its words, its plain words and the first word of each sentence. */
export type CueText = Pick<ScriptCue, "words" | "plain" | "sentences">;

/** The sentences of `cue`: all that a voice gets. */
export const cueSentences = (capabilities: Capabilities<RunStorageCapability>, cue: CueText): Sentence[] =>
  getEngine(capabilities).tts.cueSentences(cue.words, cue.plain, cue.sentences);

/** The speech of `cue`, whose sentences `speak` gives. */
export async function cueSpeech(
  capabilities: Capabilities<RunStorageCapability>,
  cue: ScriptCue,
  speak: Speak,
): Promise<CueSpeech> {
  const sentences = await Promise.all(cueSentences(capabilities, cue).map(speak));
  return getEngine(capabilities).tts.joinSpeech(sentences, cue.sentencePause);
}

/** The narration of the `cues` of a chapter, from sample 0: `speeches[i]` speaks `cues[i]`. */
export function narratedChapter(
  capabilities: Capabilities<RunStorageCapability>,
  cues: readonly ScriptCue[],
  speeches: readonly CueSpeech[],
): NarratedChapter {
  const { sampleRate } = getEngine(capabilities).catalog;
  const spoken = speeches.map(({ samples, words, sentences }) => ({ samples: samples.length, words, sentences }));
  return { speeches, narration: chapterNarration(capabilities, cues, spoken, sampleRate) };
}
