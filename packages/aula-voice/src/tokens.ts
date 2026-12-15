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

import { alignWords, type PhonemeTime, roundHalfEven, type WordTime } from "./align.ts";

/** The context of a model run, without its two pad tokens. */
export const MAX_PHONEME_LENGTH = 510;

const SENTENCE_MARKS = ".!?…";
const CLAUSE_MARKS = ",;:";

/** Speech of one cue: mono samples at `sampleRate`, and its clock in samples from its start (the
 * engine's `paceSpeech`). */
export interface Speech {
  samples: Float32Array;
  sampleRate: number;
  /** The sample where each word of the cue starts. */
  words: number[];
  /** The number of words that the narrator spoke (`spokenWords` of its phonemes): a number is
   * its words. */
  spoken?: number | null | undefined;
  /** The sample where the samples of each sentence of the cue start: before the first sound of
   * the sentence, with its margin. A wait for the first word of a sentence goes there. Null for
   * a narrator that keeps no margins (a fake of the tests): then a wait goes at its word, and at
   * the start of the speech for the first word. */
  sentences: number[] | null | undefined;
  /** The sample of the first sound of each sentence. Null as `sentences`. */
  sounds?: number[] | null | undefined;
  /** How long the narrator took to make this speech, on the clock of its worker, in seconds
   * (#1394). Absent for the first speech of a narrator (it loads the model), for a kept speech that
   * is given again, and with no clock (the CLI). A Phonon speech has the measure of its reference
   * too: the work and the length of the aula-voice speech of the same cue, made in the same call
   * (absent when the reference was a kept speech). */
  work?: { seconds: number; reference?: { work: number; seconds: number } | null | undefined } | null | undefined;
}

/** Phonemes of English text, as Kokoro's British voices read it. `many` batches independent
 * texts so the tagger can run one matrix product across them. */
export type Phonemize = ((text: string) => Promise<string>) & {
  many?: ((texts: readonly string[]) => Promise<string[]>) | null | undefined;
};

const escape = (marks: string): string => marks.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const BOUNDARIES = [
  new RegExp(`(?<=[${escape(SENTENCE_MARKS)}])\\s+`),
  new RegExp(`(?<=[${escape(CLAUSE_MARKS)}])\\s+`),
  /\s+/,
];

function* atoms(phonemes: string, maxLength: number, level: number): Generator<string> {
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
export function splitPhonemes(phonemes: string, maxLength: number): string[] {
  const all = [...atoms(phonemes.trim(), maxLength, 0)];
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

/** The sample offset of every token boundary, the leading pad included. */
export function tokenEdges(durations: ArrayLike<number>, samples: number): number[] {
  const frames = [0];
  for (let i = 0; i < durations.length; i++) frames.push((frames[i] ?? 0) + Number(durations[i]));
  const total = frames.at(-1) ?? 0;
  return frames.map((frame) => (total ? roundHalfEven(frame * (samples / total)) : 0));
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
    if (id == null) continue;
    ids.push(id);
    known.push(phoneme);
  }
  return { ids, known };
}

/** The phoneme batches of a phoneme string, of at most `maxLength` each. Newlines are not in the
 * vocabulary: without the space join, the lines run together. */
export function batchesFromPhonemes(phonemes: string, maxLength: number): string[] {
  return splitPhonemes(phonemes.split(/\s+/).filter(Boolean).join(" "), maxLength);
}

/** The number of words in `phonemes`, the phonemes that the narrator speaks: each run between
 * spaces with a sound in it. The G2P writes each spoken word as its own run, after its text
 * normalization, so "1,024" is four words ("one thousand twenty four"), and a mark alone ("—")
 * is none. */
export function spokenWords(phonemes: string): number {
  return phonemes.split(/\s+/).filter((run) => Array.from(run).some(isSound)).length;
}

/** The phoneme batches of `text`, of at most `maxLength` each, one model run each: none when it
 * has no phonemes. */
export async function batchesOf(phonemize: Phonemize, text: string, maxLength: number): Promise<string[]> {
  return batchesFromPhonemes(await phonemize(text), maxLength);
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
  return (await batchesOf(phonemize, text, MAX_PHONEME_LENGTH)).map((phonemes) => ({
    phonemes,
    ids: tokenize(vocab, phonemes).ids,
  }));
}

const STRESS = "ˈˌ";

/** True for a phoneme that is a sound: not a space, a mark or a stress mark. In context, eSpeak
 * NG drops the stress of short words, so stress marks are left out of the alignment. */
export const isSound = (phoneme: string): boolean => /\p{L}/u.test(phoneme) && !STRESS.includes(phoneme);

/** The time of each of `words`, from spoken phoneme times and the alone reading of each word
 * (`readings`, same order as `words`). */
function timesOfWordsFrom(
  words: readonly string[],
  timings: readonly PhonemeTime[],
  readings: readonly string[],
): WordTime[] {
  const read = readings.map((phonemes) => Array.from(phonemes).filter(isSound));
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

/** The time of each of `words`, from the times of its phonemes: each word is phonemized alone,
 * and its sounds are aligned to the spoken sounds (`alignWords`). When `phonemize.many` is set,
 * all words share one batched tagger call. */
export async function timesOfWords(
  phonemize: Phonemize,
  words: readonly string[],
  timings: readonly PhonemeTime[],
): Promise<WordTime[]> {
  const readings = phonemize.many
    ? await phonemize.many(words)
    : await Promise.all(words.map((word) => phonemize(word)));
  return timesOfWordsFrom(words, timings, readings);
}
