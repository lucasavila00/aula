// The narration of a chapter from the speech of its sentences, for the tests. A person's narration is made in Rust
// (crates/aula-narration).
import { fault, type Narration } from "../src/index.ts";
import type { ScriptCue, WordSounds } from "../src/generated/narration.ts";
import { joinedSpeech, narrations } from "./page-engine.ts";

/** The samples a second of the sound of a video. */
const RATE = 48_000;

/** A sentence to speak: its words, its text, and the words that have exact sounds. */
export interface Sentence {
  words: readonly string[];
  plain: string;
  ipa: readonly WordSounds[];
}

/** The speech of a sentence: its samples, and the sample where each of its words starts. */
export interface SentenceSpeech {
  samples: Float32Array;
  words: Uint32Array;
}

/** The speech of a cue: its samples, and the sample where each word and each sentence starts. */
export interface CueSpeech {
  samples: Float32Array;
  words: readonly number[];
  sentences: readonly number[];
}

/** Gives the audio and the word times of a sentence. */
export type Speak = (sentence: Sentence) => Promise<SentenceSpeech>;

/** The narration of a chapter and the speech of each of its cues. */
export interface NarratedChapter {
  speeches: readonly CueSpeech[];
  narration: Narration;
}

/** What a voice reads of a cue with no exact sounds: its words, its plain words and the first word of each sentence. */
export type CueText = Pick<ScriptCue, "words" | "plain" | "sentences">;

/** The sentences of `cue`, a cue with no exact sounds: all that a voice gets. */
export const cueSentences = ({ words, plain, sentences }: CueText): Sentence[] =>
  sentences.map((from, i) => ({
    words: words.slice(from, sentences[i + 1]),
    plain: plain.slice(from, sentences[i + 1]).join(" "),
    ipa: [],
  }));

/** The speech of `cue`, whose sentences `speak` gives. */
export const cueSpeech = async (cue: ScriptCue, speak: Speak): Promise<CueSpeech> =>
  joinedSpeech(await Promise.all(cueSentences(cue).map(speak)), cue.sentencePause);

/** The narration of each of `chapters`, from sample 0: `speeches[i]` speaks `cues[i]`. */
export function narratedChapters(
  chapters: readonly { cues: readonly ScriptCue[]; speeches: readonly CueSpeech[] }[],
): NarratedChapter[] {
  const made = narrations(
    chapters.map(({ cues, speeches }) => [cues, speeches.map((one) => ({ ...one, samples: one.samples.length }))]),
    RATE,
  );
  return made.map((narration, index) => ({ speeches: chapters[index]?.speeches ?? [], narration }));
}

/** The narration of the `cues` of one chapter: that of `narratedChapters`. */
export function narratedChapter(cues: readonly ScriptCue[], speeches: readonly CueSpeech[]): NarratedChapter {
  const [made] = narratedChapters([{ cues, speeches }]);
  if (made == null) throw new Error("the program gave no narration");
  return made;
}

/** The start of a stored speech, and the bytes before the JSON of its clock: the start, and the length of the JSON
 * (`stored::bytes` of crates/aula-narration). */
const START = "aulaspk1";
const HEAD = START.length + 4;

/** The speech of `bytes`, a file of `aula-speech/` of the asset cache. */
export function storedSpeech(bytes: Buffer): SentenceSpeech {
  if (bytes.toString("latin1", 0, START.length) !== START) fault("the bytes are not a stored speech");
  const audio = HEAD + bytes.readUInt32LE(START.length);
  const { words, samples }: { words: number[]; samples: number } = JSON.parse(bytes.toString("utf8", HEAD, audio));
  return {
    samples: Float32Array.from({ length: samples }, (_, i) => bytes.readInt16LE(audio + 2 * i) / 32_767),
    words: Uint32Array.from(words),
  };
}

/** A stored speech of silence with `count` words, each one of `seconds` seconds. */
export function silentSpeech(count: number, seconds: number): Buffer {
  const word = Math.round(RATE * seconds);
  const clock = Buffer.from(
    JSON.stringify({ samples: count * word, words: Array.from({ length: count }, (_, i) => i * word) }),
  );
  const head = Buffer.alloc(HEAD, START, "latin1");
  head.writeUInt32LE(clock.length, START.length);
  return Buffer.concat([head, clock, Buffer.alloc(2 * count * word)]);
}
