// Kokoro v1.0 speech with phoneme timings (the rules of kokoro-onnx 0.6's `create_timed`): the
// phonemes are split into batches of at most 510, each batch is one model run, its leading and trailing silence is trimmed, and the
// pause that its last mark calls for follows it. The model reports each token's duration in
// frames, which places every phoneme in time; the pauses after marks are then topped up with
// those timings. `align.ts` turns the timings into word times (`timesOfWords`).
//
// This module is pure: the narrator (the CLI's ONNX Runtime session, the web app's worker)
// passes in the model run and the phonemizer.

import { alignWords, type PhonemeTime, tokens, type WordTime } from "./align.ts";

/** Audio samples per second (fixed by Kokoro). */
export const SAMPLE_RATE = 24_000;
/** The model's context, without its two pad tokens. */
export const MAX_PHONEME_LENGTH = 510;
/** Rows of a voice file: one 256-float style per phoneme count. */
export const STYLE_SIZE = 256;

const SENTENCE_MARKS = ".!?…";
const CLAUSE_MARKS = ",;:";
const SENTENCE_PAUSE = 0.25;
const CLAUSE_PAUSE = 0.1;

/** One model run: the token ids (with the pad token 0 at both ends), the style and the speed;
 * the audio and each token's duration in frames. */
export type Infer = (
  ids: readonly number[],
  style: Float32Array,
  speed: number,
) => Promise<{ audio: Float32Array; durations: ArrayLike<number> }>;

/** Speech of one text: mono samples at `sampleRate`, and each word's time. */
export interface Speech {
  samples: Float32Array;
  sampleRate: number;
  words: WordTime[];
}

/** Phonemes of English text, as Kokoro's British voices read it. */
export type Phonemize = (text: string) => Promise<string>;

/** What a model needs besides the run: its vocabulary (phoneme -> id) and a voice file. */
export interface Voice {
  vocab: ReadonlyMap<string, number>;
  /** The voice file: one style row per phoneme count. */
  styles: Float32Array;
}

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

/** The style of `count` phonemes: row `count - 1` of the voice file. */
export function styleFor(styles: Float32Array, count: number): Float32Array {
  const rows = Math.floor(styles.length / STYLE_SIZE);
  const row = Math.min(count, rows) - 1;
  return styles.slice(row * STYLE_SIZE, (row + 1) * STYLE_SIZE);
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

function concat(parts: readonly Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const FRAME = 0.01;
const QUIET_DB = -40;
const REACH = 0.15;

/** Lengthens the pause after every sentence or clause mark to what the text asks for, inside
 * the silence the model left, and moves the later timings along (kokoro-onnx's pauses.py). */
export function insertPauses(
  audio: Float32Array,
  timings: readonly PhonemeTime[],
): { audio: Float32Array; timings: PhonemeTime[] } {
  if (!timings.length) return { audio, timings: [...timings] };
  const frame = Math.max(1, Math.floor(FRAME * SAMPLE_RATE));
  const frames = Math.floor(audio.length / frame);
  const loudness = new Float64Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let i = f * frame; i < (f + 1) * frame; i++) sum += (audio[i] ?? 0) ** 2;
    loudness[f] = Math.sqrt(sum / frame);
  }
  const limit = Math.max(0, ...loudness) * 10 ** (QUIET_DB / 20);
  const quiet = (f: number): boolean => f >= 0 && f < frames && (loudness[f] ?? 0) <= limit;
  const reach = Math.floor(REACH / FRAME);
  const parts: Float32Array[] = [];
  const moved: PhonemeTime[] = [];
  let cut = 0;
  let shift = 0;
  for (const timing of timings) {
    moved.push({ phoneme: timing.phoneme, start: timing.start + shift, end: timing.end + shift });
    const target = markPause(timing.phoneme);
    if (!target) continue;
    const at = Math.floor(Math.floor(timing.end * SAMPLE_RATE) / frame);
    const near = Array.from({ length: 2 * reach + 1 }, (_, k) => at - reach + k).toSorted(
      (a, b) => Math.abs(a - at) - Math.abs(b - at),
    );
    const inside = near.find(quiet);
    if (inside === undefined) continue;
    let start = inside;
    while (start > 0 && quiet(start - 1)) start--;
    let end = inside;
    while (end + 1 < frames && quiet(end + 1)) end++;
    const length = end - start + 1;
    const missing = target - length * FRAME;
    if (missing <= 0) continue;
    const middle = (start + Math.floor(length / 2)) * frame;
    parts.push(audio.subarray(cut, middle), new Float32Array(Math.floor(missing * SAMPLE_RATE)));
    cut = middle;
    shift += missing;
  }
  if (!parts.length) return { audio, timings: moved };
  parts.push(audio.subarray(cut));
  return { audio: concat(parts), timings: moved };
}

/** Speaks `text` at `speed` and times each of its words. */
export async function speak(
  voice: Voice,
  infer: Infer,
  phonemize: Phonemize,
  text: string,
  speed: number,
): Promise<Speech> {
  const batches = await batchesOf(phonemize, text);
  if (!batches.length) throw new Error(`Nothing to say: ${JSON.stringify(text)} has no phonemes`);
  const parts: Float32Array[] = [];
  let timings: PhonemeTime[] = [];
  let offset = 0;
  for (const [index, batch] of batches.entries()) {
    const { ids, known } = tokenize(voice.vocab, batch);
    if (!ids.length) throw new Error(`No phonemes of ${JSON.stringify(batch)} are in the model vocabulary`);
    const { audio, durations } = await infer([0, ...ids, 0], styleFor(voice.styles, ids.length), speed);
    // Without the leading pad, index i is where phoneme i starts.
    const edges = tokenEdges(durations, audio.length).slice(1);
    const [head, tail] = trimSpan(audio);
    const kept = audio.slice(head, tail);
    const clipped = edges.map((edge) => Math.min(Math.max(edge - head, 0), kept.length));
    const pause = index < batches.length - 1 ? pauseAfter(batch) : 0;
    const piece = pause ? concat([kept, new Float32Array(Math.floor(pause * SAMPLE_RATE))]) : kept;
    known.forEach((phoneme, i) => {
      const start = clipped[i];
      const end = clipped[i + 1];
      if (start === undefined || end === undefined) return;
      timings.push({ phoneme, start: (start + offset) / SAMPLE_RATE, end: (end + offset) / SAMPLE_RATE });
    });
    parts.push(piece);
    offset += piece.length;
  }
  const paused = insertPauses(concat(parts), timings);
  timings = paused.timings;
  return { samples: paused.audio, sampleRate: SAMPLE_RATE, words: await timesOfWords(phonemize, text, timings) };
}

/** The phoneme batches of `text`, one model run each: none when it has no phonemes. */
export async function batchesOf(phonemize: Phonemize, text: string): Promise<string[]> {
  // Newlines are not in the vocabulary: without this the lines run together.
  const phonemes = (await phonemize(text)).split(/\s+/).filter(Boolean).join(" ");
  return splitPhonemes(phonemes);
}

/** One model run of a text: its phonemes, and their token ids without the pad tokens. */
export interface TokenBatch {
  phonemes: string;
  ids: number[];
}

/** The token ids that Kokoro runs for `text`, one batch for each model run: the text path of
 * `speak` and `time` (numbers, phonemes, batches, token ids) with no model. Training data that
 * must match the narration at run time takes its tokens from here. */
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
const isSound = (phoneme: string): boolean => /\p{L}/u.test(phoneme) && !STRESS.includes(phoneme);

/** The time of each word of `text`, from the times of its phonemes: each word is phonemized
 * alone, and its sounds are aligned to the spoken sounds (`alignWords`). */
export async function timesOfWords(
  phonemize: Phonemize,
  text: string,
  timings: readonly PhonemeTime[],
): Promise<WordTime[]> {
  const spoken = timings.filter((timing) => isSound(timing.phoneme));
  if (!spoken.length) throw new Error("Kokoro returned no phoneme timings");
  const read: string[][] = [];
  for (const word of tokens(text)) read.push(Array.from(await phonemize(word.text)).filter(isSound));
  return alignWords(text, spoken, read);
}
