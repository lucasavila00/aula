// tiny-voca (https://huggingface.co/n4ze3m/tiny-voca): a second narrator, small and fast, with
// two American English voices, F2 and M2. It owns its whole pipeline and shares no step with
// Kokoro:
//
// 1. The text is cut into sentences, as tiny-voca's own `speak_text` cuts it. A sentence that
//    is too long for one model call is cut at its clauses, then at its words.
// 2. dizione (the narrator passes it in) gives each sentence its phoneme ids and stress.
// 3. One model call for each sentence gives its audio and the length of each token in frames
//    of 256 samples. The sentences are joined as they come: the silence of the start and end
//    tokens is the pause between two sentences. The silence before the first sentence and after
//    the last one is cut.
// 4. The token lengths give each phone a start and an end. Each source word, read alone, is
//    aligned to these phones (`alignWords`), so each word gets a start and an end.
//
// The model makes its own noise signal, so two runs give a little different audio, but the
// same token lengths and word times. `check` does not use this narrator: its clock is Kokoro.
//
// This module is pure: the narrator passes in the model call and the phonemizer.

import { type PhonemeTime, tokens, type WordTime } from "./align.ts";
import { type Speech, tokenEdges } from "./kokoro.ts";

/** The Hugging Face repository of the model, and its pinned revision. */
const TINY_VOCA_MODEL = "n4ze3m/tiny-voca";
const TINY_VOCA_REVISION = "5fe06641d0afecb3c04bc9faca2cf64d9b2b1600";

/** A file of the pinned model: its path in the repository, its size and its SHA-256. */
export interface ModelFile {
  path: string;
  bytes: number;
  sha256: string;
}

/** The files that the narrator reads: the ONNX export (float32, opset 17), and the GGUF file
 * whose tables and dictionary dizione reads. */
export const TINY_VOCA_FILES = {
  model: {
    path: "onnx/model.onnx",
    bytes: 21_386_372,
    sha256: "fe6d918791a15b82e37465981d7f27a070e46b46635e5a3482fc8dff87a1ae46",
  },
  phonemizer: {
    path: "gguf/tiny-voca-js.gguf",
    bytes: 7_988_384,
    sha256: "8436ad1c9b57c3533c925588a1b3563f906079a89c081ac0bec9f31ad6e28653",
  },
} as const satisfies Record<string, ModelFile>;

/** The URL of a file of the pinned model. */
export const tinyVocaUrl = (file: ModelFile): string =>
  `https://huggingface.co/${TINY_VOCA_MODEL}/resolve/${TINY_VOCA_REVISION}/${file.path}`;

/** The voices, in the order of the model's `voice` input. */
export const TINY_VOCA_VOICES = ["F2", "M2"] as const;
export type TinyVocaVoice = (typeof TINY_VOCA_VOICES)[number];

/** Audio samples per second, and samples per frame of a token length (fixed by the model). */
const SAMPLE_RATE = 24_000;
/** Tokens of one model call, with room to spare (tiny-voca's `say.mjs` keeps 12). */
const MAX_TOKENS = 512 - 12;
/** The loudest sample: the model can peak a little above 1. */
const PEAK = 0.99;

/** The phonemes of one text, from dizione: each symbol, its id and its stress. */
export interface TinyVocaPhonemes {
  symbols: readonly string[];
  ids: readonly number[];
  stress: readonly number[];
}

/** dizione: the phonemes of `text`, or null when it has nothing to pronounce. */
export type TinyVocaPhonemize = (text: string) => TinyVocaPhonemes | null;

/** One model call: the ids and the stress of one sentence, the voice's index and the speed;
 * the audio and the length of each token in frames. */
export type TinyVocaInfer = (
  ids: readonly number[],
  stress: readonly number[],
  voice: number,
  speed: number,
) => Promise<{ audio: Float32Array; durations: ArrayLike<number> }>;

/** What the pipeline needs from a backend. */
export interface TinyVocaParts {
  infer: TinyVocaInfer;
  phonemize: TinyVocaPhonemize;
}

const SPACE = /[\s﻿]+/g;
const SENTENCE_END = /(?<=[.!?…]["')\]]?)\s+(?=["'([]?[A-Z0-9])/;
const NOT_AN_END = /(?:\b(?:mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|no|inc|ltd|co|e\.g|i\.e|a\.m|p\.m)|\b[A-Z])\.$/i;
const READABLE = /[\p{L}\p{N}]/u;

/** The sentences of `text`, without a break after a title, an initial or inside a number
 * (tiny-voca's `sentences`). */
export function sentences(text: string): string[] {
  const parts: string[] = [];
  let current = "";
  for (const piece of text.replace(SPACE, " ").trim().split(SENTENCE_END)) {
    current = current ? `${current} ${piece}` : piece;
    if (!NOT_AN_END.test(current)) {
      parts.push(current);
      current = "";
    }
  }
  if (current) parts.push(current);
  return parts.filter((part) => READABLE.test(part));
}

/** `text` with a full stop when it ends without a mark (tiny-voca's `finished`): without one,
 * the last word breaks off. */
export function finished(text: string): string {
  const body = text.trimEnd();
  const last = body.split(/\s+/).at(-1) ?? "";
  if (!last) return text;
  const marked = READABLE.test(last) ? /[.!?…,;:]["'”’)\]»]*$/.test(last) : /[.!?…]/.test(last) || /^[,;:]$/.test(last);
  return marked ? text : `${body}.`;
}

/** The phonemes of each model call of `text`: one for each sentence, or for each clause or
 * half of a sentence that is too long. A part with nothing to pronounce is left out. */
export function utterances(phonemize: TinyVocaPhonemize, text: string): TinyVocaPhonemes[] {
  const fit = (part: string): TinyVocaPhonemes[] => {
    const phonemes = phonemize(part);
    if (phonemes === null) return [];
    if (phonemes.ids.length <= MAX_TOKENS) return [phonemes];
    const clauses = part.split(/(?<=[,;:—])\s+/);
    if (clauses.length > 1) return clauses.flatMap(fit);
    const words = part.split(" ");
    if (words.length < 2) return [];
    const half = Math.ceil(words.length / 2);
    return [...fit(words.slice(0, half).join(" ")), ...fit(words.slice(half).join(" "))];
  };
  return sentences(finished(text)).flatMap(fit);
}

/** True for a symbol that is not speech: a start, end, pad or word-space token, or a mark. */
const silent = (symbol: string): boolean => /^<(?:pad|bos|eos|sp)>$/.test(symbol) || !/\p{L}|<unk>/u.test(symbol);

/** Each source word of `text` with its start and end, from the time of each phone of the
 * speech (`spoken`, in order). dizione reads a word differently in context: it joins short words
 * ("from the"), and it changes sounds at word edges ("the" before a vowel). So each source word
 * is read alone, and its phones are aligned to the spoken phones with the fewest edits. Each
 * spoken phone then belongs to one source word. A word with no spoken phone (a dash) starts and
 * ends where the word before it ends. */
export function alignWords(text: string, spoken: readonly PhonemeTime[], phonemize: TinyVocaPhonemize): WordTime[] {
  const source = tokens(text);
  const read: string[] = [];
  const owner: number[] = [];
  source.forEach((word, index) => {
    for (const symbol of phonemize(word.text)?.symbols ?? []) {
      if (silent(symbol)) continue;
      read.push(symbol);
      owner.push(index);
    }
  });
  const n = read.length;
  const m = spoken.length;
  // cost[i * (m + 1) + j]: the fewest edits from the first i read phones to the first j spoken.
  const width = m + 1;
  const cost = new Uint32Array((n + 1) * width);
  for (let i = 0; i <= n; i++) cost[i * width] = i;
  for (let j = 0; j <= m; j++) cost[j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const same = read[i - 1] === spoken[j - 1]?.phoneme ? 0 : 1;
      cost[i * width + j] = Math.min(
        (cost[(i - 1) * width + j - 1] ?? 0) + same,
        (cost[(i - 1) * width + j] ?? 0) + 1,
        (cost[i * width + j - 1] ?? 0) + 1,
      );
    }
  }
  // Walk back: each spoken phone gets the word of the read phone it matches, or of the read
  // phone before the gap that it fills.
  const word = new Int32Array(m).fill(-1);
  let i = n;
  let j = m;
  while (j > 0) {
    const here = cost[i * width + j] ?? 0;
    if (i > 0 && here === (cost[(i - 1) * width + j - 1] ?? 0) + (read[i - 1] === spoken[j - 1]?.phoneme ? 0 : 1)) {
      word[j - 1] = owner[i - 1] ?? 0;
      i--;
      j--;
    } else if (i > 0 && here === (cost[(i - 1) * width + j] ?? 0) + 1) i--;
    else {
      word[j - 1] = owner[Math.max(i - 1, 0)] ?? 0;
      j--;
    }
  }
  const starts = new Float64Array(source.length).fill(Number.NaN);
  const ends = new Float64Array(source.length).fill(Number.NaN);
  spoken.forEach((phone, k) => {
    const w = word[k] ?? -1;
    if (w < 0) return;
    if (Number.isNaN(starts[w] ?? Number.NaN)) starts[w] = phone.start;
    ends[w] = phone.end;
  });
  let last = 0;
  return source.map((token, w) => {
    const start = starts[w] ?? Number.NaN;
    const end = ends[w] ?? Number.NaN;
    const found = !Number.isNaN(start) && start >= last;
    const time = { text: token.text, char: token.char, start: ms(found ? start : last), end: ms(found ? end : last) };
    if (found) last = end;
    return time;
  });
}

/** Rounds to milliseconds. */
const ms = (seconds: number): number => Math.round(seconds * 1000) / 1000;

/** `audio` scaled down so that no sample is louder than `PEAK`. */
function limited(audio: Float32Array): Float32Array {
  let loudest = 0;
  for (const sample of audio) loudest = Math.max(loudest, Math.abs(sample));
  if (loudest <= PEAK) return audio;
  const scale = PEAK / loudest;
  return audio.map((sample) => sample * scale);
}

/** Speaks `text` at `speed` with `voice`, and times each of its words. */
export async function speakTinyVoca(
  parts: TinyVocaParts,
  voice: TinyVocaVoice,
  text: string,
  speed: number,
): Promise<Speech> {
  const calls = utterances(parts.phonemize, text);
  if (!calls.length) throw new Error(`Nothing to say: ${JSON.stringify(text)} has no phonemes`);
  const pieces: { audio: Float32Array; edges: number[]; symbols: readonly string[] }[] = [];
  for (const phonemes of calls) {
    const { audio, durations } = await parts.infer(
      phonemes.ids,
      phonemes.stress,
      TINY_VOCA_VOICES.indexOf(voice),
      speed,
    );
    pieces.push({ audio, edges: tokenEdges(durations, audio.length), symbols: phonemes.symbols });
  }
  // Cut the start token of the first call and the end token of the last: the silence before
  // and after the speech.
  const head = pieces[0]?.edges[1] ?? 0;
  const lastPiece = pieces.at(-1);
  const tail = lastPiece ? (lastPiece.edges.at(-2) ?? lastPiece.audio.length) : 0;
  const samples = new Float32Array(pieces.reduce((n, piece) => n + piece.audio.length, 0) - head);
  const timings: PhonemeTime[] = [];
  let offset = -head;
  for (const piece of pieces) {
    samples.set(offset < 0 ? piece.audio.subarray(-offset) : piece.audio, Math.max(offset, 0));
    piece.symbols.forEach((symbol, i) => {
      const start = Math.max((piece.edges[i] ?? 0) + offset, 0);
      const end = Math.max((piece.edges[i + 1] ?? 0) + offset, 0);
      if (!silent(symbol)) timings.push({ phoneme: symbol, start: start / SAMPLE_RATE, end: end / SAMPLE_RATE });
    });
    offset += piece.audio.length;
  }
  const length = samples.length - ((lastPiece?.audio.length ?? 0) - tail);
  return {
    samples: limited(samples.slice(0, length)),
    sampleRate: SAMPLE_RATE,
    words: alignWords(text, timings, parts.phonemize),
  };
}

/** The id of tiny-voca (the pinned revision, the voice) on `backend`. */
export const tinyVocaId = (voice: TinyVocaVoice, backend: string): string =>
  `${TINY_VOCA_MODEL}@${TINY_VOCA_REVISION}/${voice}/${backend}`;
