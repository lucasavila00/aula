// The token path of a narration, with no model: English text to phonemes, the phonemes cut into
// batches of at most 510 (one model run each), the token ids of each batch in Kokoro v1.0's token
// table, the pause after a batch, the place of each token in the audio, and the time of each word.
// These are the rules of kokoro-onnx 0.6's `create_timed`. Kokoro is not a narrator of aula, but
// its token table (vocab.ts) and these rules stay: `aula tokens` gives the token ids of texts with
// them, and the aula-voice narrator (aula-voice.ts, a small model trained on Kokoro's speech) uses
// the same tokens, in batches of at most 250. The aula-voice data and its gate copy these rules,
// so a change here changes the training data.
//
// This module is pure: the caller passes in the phonemizer (phonemize.ts) and the token table.

import { alignWords, type PhonemeTime, type WordTime } from "./align.ts";

/** The context of a model run, without its two pad tokens. */
export const MAX_PHONEME_LENGTH = 510;

const SENTENCE_MARKS = ".!?…";
const CLAUSE_MARKS = ",;:";
const SENTENCE_PAUSE = 0.25;
const CLAUSE_PAUSE = 0.1;

/** Speech of one cue: mono samples at `sampleRate`, and the time of each of its words. */
export interface Speech {
  samples: Float32Array;
  sampleRate: number;
  words: WordTime[];
}

/** Phonemes of English text, as Kokoro's British voices read it. */
export type Phonemize = (text: string) => Promise<string>;

const escape = (marks: string): string => marks.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const BOUNDARIES = [
  new RegExp(`(?<=[${escape(SENTENCE_MARKS)}])\\s+`),
  new RegExp(`(?<=[${escape(CLAUSE_MARKS)}])\\s+`),
  /\s+/,
];

function* atoms(phonemes: string, maxLength: number, level = 0): Generator<string> {
  if (phonemes.length <= maxLength) {
    if (phonemes) yield phonemes;
    return;
  }
  for (let index = level; index < BOUNDARIES.length; index++) {
    const boundary = BOUNDARIES[index];
    const pieces = boundary ? phonemes.split(boundary) : [];
    if (pieces.length > 1) {
      for (const piece of pieces) yield* atoms(piece.trim(), maxLength, index + 1);
      return;
    }
  }
  for (let start = 0; start < phonemes.length; start += maxLength) yield phonemes.slice(start, start + maxLength);
}

function pack(lengths: readonly number[], limit: number): [number, number][] {
  const batches: [number, number][] = [];
  let start = 0;
  let size = 0;
  lengths.forEach((length, index) => {
    const candidate = index === start ? length : size + 1 + length;
    if (candidate > limit && index > start) {
      batches.push([start, index]);
      start = index;
      size = length;
    } else size = candidate;
  });
  if (lengths.length) batches.push([start, lengths.length]);
  return batches;
}

/** Splits phonemes into evenly sized batches of at most `maxLength`, at the least disruptive
 * boundary: sentence, clause, word, and only as a last resort mid-word. */
export function splitPhonemes(phonemes: string, maxLength = MAX_PHONEME_LENGTH): string[] {
  const all = [...atoms(phonemes.trim(), maxLength)];
  if (!all.length) return [];
  const lengths = all.map((atom) => atom.length);
  const fewest = pack(lengths, maxLength).length;
  let low = Math.max(...lengths);
  let high = maxLength;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (pack(lengths, middle).length <= fewest) high = middle;
    else low = middle + 1;
  }
  return pack(lengths, low).map(([start, end]) => all.slice(start, end).join(" "));
}

/** Seconds of silence after a batch that ends with this text. */
export function pauseAfter(phonemes: string): number {
  return markPause(phonemes.trimEnd().slice(-1));
}

/** Seconds of silence that mark `phoneme` calls for: a sentence mark, a clause mark, or none. */
function markPause(phoneme: string): number {
  if (phoneme && SENTENCE_MARKS.includes(phoneme)) return SENTENCE_PAUSE;
  if (phoneme && CLAUSE_MARKS.includes(phoneme)) return CLAUSE_PAUSE;
  return 0;
}

/** The sample offset of every token boundary, the leading pad included. */
export function tokenEdges(durations: ArrayLike<number>, samples: number): number[] {
  const frames = [0];
  for (let i = 0; i < durations.length; i++) frames.push((frames[i] ?? 0) + Number(durations[i]));
  const total = frames.at(-1) ?? 0;
  return frames.map((frame) => (total ? roundHalfEven(frame * (samples / total)) : 0));
}

function roundHalfEven(value: number): number {
  const floor = Math.floor(value);
  const rest = value - floor;
  if (rest !== 0.5) return Math.round(value);
  return floor % 2 === 0 ? floor : floor + 1;
}

/** The non-silent span `[start, end)` of `audio`: librosa's `trim` with its defaults (60 dB
 * below the loudest frame's RMS, frames of 2048, hop 512, centred). */
export function trimSpan(audio: Float32Array): [number, number] {
  const frameLength = 2048;
  const hop = 512;
  const half = frameLength / 2;
  const count = 1 + Math.floor(audio.length / hop);
  const rms = new Float64Array(count);
  for (let f = 0; f < count; f++) {
    let sum = 0;
    for (let i = f * hop - half; i < f * hop + half; i++) {
      const sample = i >= 0 && i < audio.length ? (audio[i] ?? 0) : 0;
      sum += sample * sample;
    }
    rms[f] = Math.sqrt(sum / frameLength);
  }
  const loudest = Math.max(...rms);
  const floor = 1e-5;
  const db = (value: number): number => 20 * Math.log10(Math.max(value, floor));
  const reference = db(loudest);
  let first = -1;
  let last = -1;
  rms.forEach((value, f) => {
    if (db(value) - reference > -60) {
      if (first < 0) first = f;
      last = f;
    }
  });
  if (first < 0) return [0, 0];
  return [first * hop, Math.min(audio.length, (last + 1) * hop)];
}

/** Ids of the phonemes in the vocabulary, and those phonemes (one to one). */
export function tokenize(vocab: ReadonlyMap<string, number>, phonemes: string): { ids: number[]; known: string[] } {
  const ids: number[] = [];
  const known: string[] = [];
  for (const phoneme of phonemes) {
    const id = vocab.get(phoneme);
    if (id === undefined) continue;
    ids.push(id);
    known.push(phoneme);
  }
  return { ids, known };
}

/** The phoneme batches of `text`, of at most `maxLength` each, one model run each: none when it
 * has no phonemes. */
export async function batchesOf(phonemize: Phonemize, text: string, maxLength = MAX_PHONEME_LENGTH): Promise<string[]> {
  // Newlines are not in the vocabulary: without this the lines run together.
  const phonemes = (await phonemize(text)).split(/\s+/).filter(Boolean).join(" ");
  return splitPhonemes(phonemes, maxLength);
}

/** One model run of a text: its phonemes, and their token ids without the pad tokens. */
export interface TokenBatch {
  phonemes: string;
  ids: number[];
}

/** The token ids of `text`, one batch for each model run (numbers, phonemes, batches, token ids),
 * with no model. Training data that must match the narration at run time takes its tokens from
 * here (`aula tokens`). */
export async function tokenBatches(
  vocab: ReadonlyMap<string, number>,
  phonemize: Phonemize,
  text: string,
): Promise<TokenBatch[]> {
  return (await batchesOf(phonemize, text)).map((phonemes) => ({ phonemes, ids: tokenize(vocab, phonemes).ids }));
}

const STRESS = "ˈˌ";

/** True for a phoneme that is a sound: not a space, a mark or a stress mark. In context, eSpeak
 * NG drops the stress of short words, so stress marks are left out of the alignment. */
export const isSound = (phoneme: string): boolean => /\p{L}/u.test(phoneme) && !STRESS.includes(phoneme);

/** Words whose reading often changes next to other words: short words and words with digits.
 * Longer content words keep the same sounds in context, so a joined read can replace an alone
 * read when no such word is present. */
function readingMayDependOnContext(word: string): boolean {
  const core = word.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "");
  return core.length <= 3 || /\d/.test(core);
}

/** The sounds of each of `words`, always phonemized alone. */
export async function aloneSoundsPerWord(phonemize: Phonemize, words: readonly string[]): Promise<string[][]> {
  const read: string[][] = [];
  for (const word of words) read.push(Array.from(await phonemize(word)).filter(isSound));
  return read;
}

/** The sounds of each of `words` for alignment. When no word's reading depends on its
 * neighbours and the joined cue yields one phoneme piece per word, one phonemize of the cue
 * is enough (callers that already phonemized the cue hit the process cache). Otherwise each
 * word is phonemized alone. The process cache in `britishPhonemizer` removes repeats. */
export async function aloneSounds(phonemize: Phonemize, words: readonly string[]): Promise<string[][]> {
  if (!words.length) return [];
  if (words.length === 1) {
    const word = words[0] ?? "";
    return [Array.from(await phonemize(word)).filter(isSound)];
  }
  if (!words.some(readingMayDependOnContext)) {
    const joined = await phonemize(words.join(" "));
    const pieces = joined.split(/\s+/).filter(Boolean);
    if (pieces.length === words.length) {
      return pieces.map((piece) => Array.from(piece).filter(isSound));
    }
  }
  return aloneSoundsPerWord(phonemize, words);
}

/** The time of each of `words`, from the times of its phonemes: each word is phonemized alone
 * (or via an equivalent joined read), and its sounds are aligned to the spoken sounds
 * (`alignWords`). */
export async function timesOfWords(
  phonemize: Phonemize,
  words: readonly string[],
  timings: readonly PhonemeTime[],
): Promise<WordTime[]> {
  const read = await aloneSounds(phonemize, words);
  const spoken = timings.filter((timing) => isSound(timing.phoneme));
  if (!spoken.length) {
    const text = JSON.stringify(words.join(" "));
    throw new Error(
      read.some((w) => w.length > 0)
        ? `the narrator gave no phoneme timings for ${text}`
        : `Nothing to say: ${text} has no spoken sounds`,
    );
  }
  return alignWords(words, spoken, read);
}
