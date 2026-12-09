// The pace of a cue (#1009), the same for each voice: a voice makes the audio of each sentence of a
// cue, and `pacedSpeech` cuts each one to its sound (`soundSpan`: from the first to the last 10 ms
// frame above -40 dBFS) and puts the set pause between two sentences. So a speech has no silence
// before its first sound or after its last sound, and the engine puts the pause between two cues
// (`chapterNarration`).

import type { WordTime } from "./align.ts";

/** How a cue is paced: the first word of each sentence (`ScriptCue.sentences`), and the seconds
 * from the last sound of a sentence to the first sound of the next (`ScriptCue.sentencePause`). */
export interface SentencePace {
  sentences: ArrayLike<number>;
  sentencePause: number;
}

/** The sound of one sentence in the raw audio: samples `[start, end)`. */
interface Span {
  start: number;
  end: number;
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

/** The words of each sentence of a cue of `count` words: `[first, end)`. */
export function sentenceRanges(sentences: ArrayLike<number>, count: number): [number, number][] {
  const starts = sentenceStarts(sentences, count);
  return starts.map((start, k) => [start, starts[k + 1] ?? count]);
}

/** A cue, paced: its samples, and the place of the first sound of each sentence in them. */
export interface Paced {
  samples: Float32Array<ArrayBuffer>;
  /** The sample of the first sound of each sentence. */
  starts: number[];
  /** The time of each word, when the voice gave the word times of each sentence. */
  words: WordTime[] | null;
}

/** The speech of a cue from the audio of each of its sentences (`sounds[k]`, at `rate`): each sound
 * cut to its span of sound (`soundSpan`), one after the other with `pause` seconds between them,
 * with a fade of 5 ms at each cut. `times[k]`, when given, is the time of each word of sentence k
 * in `sounds[k]`: each moves with its sentence, and stays inside its span. A sentence with no
 * sound is an error that names it (`texts[k]`). */
export function pacedSpeech(
  sounds: readonly Float32Array[],
  rate: number,
  pause: number,
  texts: readonly string[],
  times?: readonly (readonly WordTime[])[],
): Paced {
  const spans = sounds.map((sound, k) => {
    const span = soundSpan(sound, rate);
    if (!span) throw new Error(`the voice gave no sound for the sentence ${JSON.stringify(texts[k] ?? "")}`);
    return span;
  });
  const gap = Math.round(pause * rate);
  const starts: number[] = [];
  let length = 0;
  for (const [k, span] of spans.entries()) {
    if (k > 0) length += gap;
    starts.push(length);
    length += span.end - span.start;
  }
  const samples = new Float32Array(length);
  const fade = Math.round(rate / 200);
  for (const [k, span] of spans.entries()) {
    const at = starts[k] ?? 0;
    const size = span.end - span.start;
    samples.set((sounds[k] ?? new Float32Array()).subarray(span.start, span.end), at);
    const edge = Math.min(fade, Math.floor(size / 2));
    for (let i = 0; i < edge; i++) {
      samples[at + i] = (samples[at + i] ?? 0) * (i / edge);
      samples[at + size - 1 - i] = (samples[at + size - 1 - i] ?? 0) * (i / edge);
    }
  }
  const words =
    times?.flatMap((sentence, k) => {
      const span = spans[k] ?? { start: 0, end: 0 };
      const at = starts[k] ?? 0;
      const move = (seconds: number): number =>
        (at + Math.min(Math.max(Math.round(seconds * rate), span.start), span.end) - span.start) / rate;
      return sentence.map((word) => ({ text: word.text, start: move(word.start), end: move(word.end) }));
    }) ?? null;
  return { samples, starts, words };
}

/** Samples of one frame of the level scan: 10 ms at `rate`. */
const frameOf = (rate: number): number => Math.round(rate / 100);
/** A frame is sound when its RMS level is above -40 dBFS. */
const SOUND = 10 ** (-40 / 20);

/** The span of sound of `piece` at `rate`: from the start of its first 10 ms frame above -40 dBFS
 * RMS to the end of its last one (a last frame that is shorter counts too). None when no frame is
 * sound. */
export function soundSpan(piece: Float32Array, rate: number): Span | null {
  const frame = frameOf(rate);
  let first = -1;
  let last = -1;
  for (let at = 0; at < piece.length; at += frame) {
    const end = Math.min(at + frame, piece.length);
    let power = 0;
    for (let i = at; i < end; i++) power += (piece[i] ?? 0) ** 2;
    if (Math.sqrt(power / (end - at)) > SOUND) {
      if (first < 0) first = at;
      last = end;
    }
  }
  return first < 0 ? null : { start: first, end: last };
}
