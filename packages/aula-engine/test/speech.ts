// The narration of a chapter from the speech of its sentences, for the tests. A person's narration is made in Rust
// (crates/aula-narration).
import type { Capabilities } from "@beff/diy";

import {
  type CueSpeech,
  getEngine,
  type Narration,
  type RunStorageCapability,
  type Sentence,
  type SentenceSpeech,
} from "../src/index.ts";
import type { Cue } from "../src/generated/narration.ts";
import { narrations } from "./page-engine.ts";

/** Gives the audio and the word times of a sentence. */
export type Speak = (sentence: Sentence) => Promise<SentenceSpeech>;

/** The narration of a chapter and the speech of each of its cues. */
export interface NarratedChapter {
  speeches: readonly CueSpeech[];
  narration: Narration;
}

/** What a voice reads of a cue: its words, its plain words and the first word of each sentence. */
export type CueText = Pick<Cue, "words" | "plain" | "sentences">;

/** The sentences of `cue`: all that a voice gets. */
export const cueSentences = (capabilities: Capabilities<RunStorageCapability>, cue: CueText): Sentence[] =>
  getEngine(capabilities).tts.cueSentences([...cue.words], [...cue.plain], Uint32Array.from(cue.sentences));

/** The speech of `cue`, whose sentences `speak` gives. */
export async function cueSpeech(
  capabilities: Capabilities<RunStorageCapability>,
  cue: Cue,
  speak: Speak,
): Promise<CueSpeech> {
  const sentences = await Promise.all(cueSentences(capabilities, cue).map(speak));
  return getEngine(capabilities).tts.joinSpeech(sentences, cue.sentencePause);
}

/** The samples of `speech`. */
const spoken = ({ samples, words, sentences }: CueSpeech) => ({
  samples: samples.length,
  words: [...words],
  sentences: [...sentences],
});

/** The narration of each of `chapters`, from sample 0: `speeches[i]` speaks `cues[i]`. */
export function narratedChapters(
  capabilities: Capabilities<RunStorageCapability>,
  chapters: readonly { cues: readonly Cue[]; speeches: readonly CueSpeech[] }[],
): NarratedChapter[] {
  const made = narrations(
    chapters.map(({ cues, speeches }) => [cues, speeches.map(spoken)]),
    getEngine(capabilities).catalog.sampleRate,
  );
  return made.map((narration, index) => ({ speeches: chapters[index]?.speeches ?? [], narration }));
}

/** The narration of the `cues` of one chapter: that of `narratedChapters`. */
export function narratedChapter(
  capabilities: Capabilities<RunStorageCapability>,
  cues: readonly Cue[],
  speeches: readonly CueSpeech[],
): NarratedChapter {
  const [made] = narratedChapters(capabilities, [{ cues, speeches }]);
  if (made == null) throw new Error("the program gave no narration");
  return made;
}
