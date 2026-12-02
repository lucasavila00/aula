// tiny-voca (https://huggingface.co/n4ze3m/tiny-voca): the narrator, small and fast, with the
// American English male voice M2 of the model. It owns its whole pipeline:
//
// 1. The text is cut into sentences, as tiny-voca's own `speak_text` cuts it. A sentence that
//    is too long for one model call is cut at its clauses, then at its words.
// 2. dizione (the narrator passes it in) gives each sentence its phoneme ids and stress.
// 3. One model call for each sentence (aula's engine, aula-tts: `tiny-voca-tts.ts`) gives its
//    audio and the length of each token in frames of 256 samples. The sentences are joined as they come: the silence of the start and end
//    tokens is the pause between two sentences. The silence before the first sentence and after
//    the last one is cut.
// 4. The token lengths give each phone a start and an end. Each source word, read alone, is
//    aligned to these phones (`alignWords` of `align.ts`), so each word gets a start and an end.
//
// The engine's noise signal comes from a fixed seed, so every run gives the same audio. `time`
// asks the engine for the token lengths only: it runs no vocoder, and its clock is the clock of
// `speak`.
//
// This module is pure: the narrator passes in the model and the phonemizer.

import { alignWords, type PhonemeTime, tokens } from "./align.ts";
import { type Speech, tokenEdges } from "./kokoro.ts";
import type { Timing } from "./narrator.ts";

/** The Hugging Face repository of the model, and its pinned revision. */
const TINY_VOCA_MODEL = "n4ze3m/tiny-voca";
export const TINY_VOCA_REVISION = "5fe06641d0afecb3c04bc9faca2cf64d9b2b1600";

/** A file of the pinned model: its path in the repository, its size and its SHA-256. */
export interface ModelFile {
  path: string;
  bytes: number;
  sha256: string;
}

/** The file of the model that the narrator reads: aula-tts's weight file, made from the ONNX
 * export of the pinned revision. It is a release of aula-voice; the notes of the release say how
 * to make it again. dizione's tables come from the GGUF file of the same revision
 * (packages/dizione/tables.ts). */
export const TINY_VOCA_FILES = {
  weights: {
    path: "tiny-voca.avw",
    bytes: 19_707_440,
    sha256: "762a9c23cc04a62766f5f515b559b008921cbffe7a6ddd4d545f702e36a16c0d",
  },
} as const satisfies Record<string, ModelFile>;

/** The release of aula-voice with the weight file. */
const TINY_VOCA_RELEASE = "https://github.com/lucasavila00/aula-voice/releases/download/tiny-voca-avw-1";

/** The URL of a file of the pinned model. */
export const tinyVocaUrl = (file: ModelFile): string => `${TINY_VOCA_RELEASE}/${file.path}`;

/** The voice of the narrator: M2, an American English male voice. `index` is its value in the
 * model's `voice` input. */
const VOICE = { name: "M2", index: 1 } as const;

/** Audio samples per second, and samples per frame of a token length (fixed by the model). */
const SAMPLE_RATE = 24_000;
const HOP = 256;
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

/** The model calls, for the ids and the stress of one sentence, the voice's index and the speed:
 * the length of each token in frames, with or without the audio. */
export interface TinyVocaModel {
  speak(
    ids: readonly number[],
    stress: readonly number[],
    voice: number,
    speed: number,
  ): { audio: Float32Array; durations: ArrayLike<number> };
  durations(ids: readonly number[], stress: readonly number[], voice: number, speed: number): ArrayLike<number>;
}

/** What the pipeline needs: the model and the phonemizer. */
export interface TinyVocaParts {
  model: TinyVocaModel;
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

/** `audio` scaled down so that no sample is louder than `PEAK`. */
function limited(audio: Float32Array): Float32Array {
  let loudest = 0;
  for (const sample of audio) loudest = Math.max(loudest, Math.abs(sample));
  if (loudest <= PEAK) return audio;
  const scale = PEAK / loudest;
  return audio.map((sample) => sample * scale);
}

/** The calls of `text`, laid out: the pieces, the place of each one, the length of all of them,
 * the length less the silence after the speech, and each word's time. The silence before the
 * speech is cut: the first piece's place is below 0. Without `audio`, the model gives the token
 * lengths only, and the pieces have no samples. */
function layout(parts: TinyVocaParts, text: string, speed: number, audio: boolean) {
  const calls = utterances(parts.phonemize, text);
  if (!calls.length) throw new Error(`Nothing to say: ${JSON.stringify(text)} has no phonemes`);
  const pieces = calls.map((phonemes) => {
    const spoken = audio
      ? parts.model.speak(phonemes.ids, phonemes.stress, VOICE.index, speed)
      : { audio: null, durations: parts.model.durations(phonemes.ids, phonemes.stress, VOICE.index, speed) };
    let frames = 0;
    for (let i = 0; i < spoken.durations.length; i++) frames += Number(spoken.durations[i]);
    const length = spoken.audio?.length ?? frames * HOP;
    return { audio: spoken.audio, length, edges: tokenEdges(spoken.durations, length), symbols: phonemes.symbols };
  });
  // Cut the start token of the first call and the end token of the last: the silence before
  // and after the speech.
  const head = pieces[0]?.edges[1] ?? 0;
  const lastPiece = pieces.at(-1);
  const tail = lastPiece ? (lastPiece.edges.at(-2) ?? lastPiece.length) : 0;
  const total = pieces.reduce((n, piece) => n + piece.length, 0) - head;
  const timings: PhonemeTime[] = [];
  const places: number[] = [];
  let offset = -head;
  for (const piece of pieces) {
    places.push(offset);
    piece.symbols.forEach((symbol, i) => {
      const start = Math.max((piece.edges[i] ?? 0) + offset, 0);
      const end = Math.max((piece.edges[i + 1] ?? 0) + offset, 0);
      if (!silent(symbol)) timings.push({ phoneme: symbol, start: start / SAMPLE_RATE, end: end / SAMPLE_RATE });
    });
    offset += piece.length;
  }
  const words = alignWords(
    text,
    timings,
    tokens(text).map((word) => (parts.phonemize(word.text)?.symbols ?? []).filter((symbol) => !silent(symbol))),
  );
  return { pieces, places, total, length: total - ((lastPiece?.length ?? 0) - tail), words };
}

/** Speaks `text` at `speed`, and times each of its words. */
export function speakTinyVoca(parts: TinyVocaParts, text: string, speed: number): Speech {
  const { pieces, places, total, length, words } = layout(parts, text, speed, true);
  const samples = new Float32Array(total);
  pieces.forEach((piece, i) => {
    const offset = places[i] ?? 0;
    const audio = piece.audio ?? new Float32Array(piece.length);
    samples.set(offset < 0 ? audio.subarray(-offset) : audio, Math.max(offset, 0));
  });
  return { samples: limited(samples.slice(0, length)), sampleRate: SAMPLE_RATE, words };
}

/** The clock of `text` at `speed`: the length of `speakTinyVoca`'s samples and its word times,
 * from the token lengths alone. */
export function timeTinyVoca(parts: TinyVocaParts, text: string, speed: number): Timing {
  const { length, words } = layout(parts, text, speed, false);
  return { samples: length, sampleRate: SAMPLE_RATE, words };
}

/** The id of tiny-voca (the pinned revision, the voice) on `backend`. */
export const tinyVocaId = (backend: string): string =>
  `${TINY_VOCA_MODEL}@${TINY_VOCA_REVISION}/${VOICE.name}/${backend}`;
