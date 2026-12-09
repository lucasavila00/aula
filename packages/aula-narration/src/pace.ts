// The pace of a cue (#1009): each narrator cuts its speech to the sound of each sentence, and puts
// the set pause between two sentences. So a speech has no silence before its first sound or after
// its last sound, and the engine puts the pause between two cues (`chapterNarration`).
//
// A narrator gives the span of sound of each sentence in its raw audio: aula-voice from its token
// lengths, Phonon from a level scan (`soundSpan`). `placeSpans` puts the spans one after the other
// with the pause between them, `cutSpans` copies their samples there, and `placeWords` moves the
// word times. The same spans give the same clock with or without the samples.

import type { PhonemeTime, WordTime } from "./align.ts";

/** How a cue is paced: the first word of each sentence (`ScriptCue.sentences`), and the seconds
 * from the last sound of a sentence to the first sound of the next (`ScriptCue.sentencePause`). */
export interface Pace {
  sentences: ArrayLike<number>;
  sentencePause: number;
}

/** The sound of one sentence in the raw audio: samples `[start, end)`. */
export interface Span {
  start: number;
  end: number;
}

/** The place of each span when the spans are one after the other with `pause` samples between
 * two of them, from sample 0, and the length of all of them. */
export function placeSpans(spans: readonly Span[], pause: number): { at: number[]; length: number } {
  const at: number[] = [];
  let length = 0;
  for (const [k, span] of spans.entries()) {
    if (k > 0) length += pause;
    at.push(length);
    length += span.end - span.start;
  }
  return { at, length };
}

/** Samples of the fade at each edge of a span at `rate` (5 ms): a cut in the sound does not
 * click. */
const fadeOf = (rate: number): number => Math.round(rate / 200);

/** The samples of `raw` (at `rate`) in `spans`, each at its place `at` (`placeSpans`), in silence
 * of `length` samples. Each span fades in and out over 5 ms at its edges. */
export function cutSpans(
  raw: Float32Array,
  rate: number,
  spans: readonly Span[],
  at: readonly number[],
  length: number,
): Float32Array<ArrayBuffer> {
  const out = new Float32Array(length);
  for (const [k, span] of spans.entries()) {
    const place = at[k] ?? 0;
    const size = span.end - span.start;
    out.set(raw.subarray(span.start, span.end), place);
    const fade = Math.min(fadeOf(rate), Math.floor(size / 2));
    for (let i = 0; i < fade; i++) {
      const gain = i / fade;
      out[place + i] = (out[place + i] ?? 0) * gain;
      out[place + size - 1 - i] = (out[place + size - 1 - i] ?? 0) * gain;
    }
  }
  return out;
}

/** The first word of each sentence of `count` words, with `0` first and in order: the sentences
 * of the cue. Any other list is an error of the caller. */
function sentenceStarts(sentences: ArrayLike<number>, count: number): number[] {
  const starts = Array.from(sentences);
  const ordered = starts.every((start, k) => k === 0 || start > (starts[k - 1] ?? 0));
  if (starts[0] !== 0 || !ordered || (starts.at(-1) ?? 0) >= Math.max(count, 1)) {
    throw new Error(`the sentence starts ${JSON.stringify(starts)} do not fit a cue of ${String(count)} words`);
  }
  return starts;
}

/** The words of each sentence of `words`: `[first, end)`. */
function sentenceRanges(sentences: ArrayLike<number>, count: number): [number, number][] {
  const starts = sentenceStarts(sentences, count);
  return starts.map((start, k) => [start, starts[k + 1] ?? count]);
}

/** The span of sound of each sentence from the word times `words` of the raw audio (seconds) at
 * `rate`: from the start of its first word with a sound to the end of its last sound, and `tail`
 * samples more. A word time is rounded to the millisecond, so each edge is the nearest edge of a
 * phoneme of `sounds` (the sounds of the raw audio, exact). A span ends at the latest where the
 * next span starts, and the last one at `total` (the raw length), so no two spans share a sample.
 * A sentence with no sound is an error. */
export function spansOfWords(
  words: readonly WordTime[],
  sentences: ArrayLike<number>,
  sounds: readonly PhonemeTime[],
  rate: number,
  tail: number,
  total: number,
): Span[] {
  const nearest = (seconds: number, edge: "start" | "end"): number => {
    let best = sounds[0]?.[edge] ?? seconds;
    for (const sound of sounds) if (Math.abs(sound[edge] - seconds) < Math.abs(best - seconds)) best = sound[edge];
    return Math.round(best * rate);
  };
  const edges = sentenceRanges(sentences, words.length).map(([first, end]) => {
    const sounding = words.slice(first, end).filter((word) => word.end > word.start);
    const head = sounding[0];
    if (!head) {
      const text = words.slice(first, end).map((word) => word.text);
      throw new Error(`the sentence ${JSON.stringify(text.join(" "))} has no sound`);
    }
    return { start: nearest(head.start, "start"), end: nearest(Math.max(...sounding.map((w) => w.end)), "end") };
  });
  return edges.map((edge, k) => ({
    start: edge.start,
    end: Math.min(edge.end + tail, edges[k + 1]?.start ?? total, total),
  }));
}

/** The word times `words` (seconds in the raw audio at `rate`) in the paced audio: a word of
 * sentence k moves with its span `spans[k]` to `at[k]`, and stays inside it. */
export function placeWords(
  words: readonly WordTime[],
  sentences: ArrayLike<number>,
  spans: readonly Span[],
  at: readonly number[],
  rate: number,
): WordTime[] {
  const out: WordTime[] = [];
  for (const [k, [first, end]] of sentenceRanges(sentences, words.length).entries()) {
    const span = spans[k] ?? { start: 0, end: 0 };
    const place = at[k] ?? 0;
    const move = (seconds: number): number =>
      (place + Math.min(Math.max(Math.round(seconds * rate), span.start), span.end) - span.start) / rate;
    for (const word of words.slice(first, end))
      out.push({ text: word.text, start: move(word.start), end: move(word.end) });
  }
  return out;
}

/** Samples of one frame of the level scan: 10 ms at `rate`. */
const frameOf = (rate: number): number => Math.round(rate / 100);
/** A frame is sound when its RMS level is above -40 dBFS. */
const SOUND = 10 ** (-40 / 20);

/** The span of sound of `piece` at `rate`: from the start of its first 10 ms frame above -40 dBFS
 * RMS to the end of its last one. None when no frame is sound. */
export function soundSpan(piece: Float32Array, rate: number): Span | null {
  const frame = frameOf(rate);
  let first = -1;
  let last = -1;
  for (let at = 0; at + frame <= piece.length; at += frame) {
    let power = 0;
    for (let i = at; i < at + frame; i++) power += (piece[i] ?? 0) ** 2;
    if (Math.sqrt(power / frame) > SOUND) {
      if (first < 0) first = at;
      last = at + frame;
    }
  }
  return first < 0 ? null : { start: first, end: last };
}
