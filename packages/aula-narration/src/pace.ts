// The pace of a cue (#1009), the same for each voice: a voice makes the audio of each sentence of a
// cue, and `pacedSpeech` finds its sound (`soundSpan`: from the first to the last 10 ms frame above
// -40 dBFS). It keeps a fixed margin of the audio around the sound (#1075): `LEAD_MARGIN` before
// the first sound and `TRAIL_MARGIN` after the last sound, so a soft onset or the decay of the last
// sound is not cut. Silence fills a margin where the audio is shorter. It puts the set pause from
// the last sound of a sentence to the first sound of the next: the two margins are part of it. So
// each speech has exactly `LEAD_MARGIN` before its first sound and `TRAIL_MARGIN` after its last
// sound, for each voice, and the engine puts the pause between two cues in the same way
// (`chapterNarration`).
//
// `paceSpans` is these places with no audio: the predicted clock of `aula check`, `aula timeline`
// and `aula preview` (#1362, #1384) gives it the sound of each sentence from the durations of its
// tokens.

import { LEAD_MARGIN, TRAIL_MARGIN } from "@beff/aula-core/text";

import type { WordTime } from "./align.ts";

/** How a cue is paced: the first word of each sentence (`ScriptCue.sentences`), and the seconds
 * from the last sound of a sentence to the first sound of the next (`ScriptCue.sentencePause`). */
export interface SentencePace {
  sentences: ArrayLike<number>;
  sentencePause: number;
}

/** The sound of one sentence: samples `[start, end)`. */
export interface Span {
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

/** A cue, paced: its samples, and the place of the first sound of each sentence in them (the first
 * is at `LEAD_MARGIN`). */
export interface Paced {
  samples: Float32Array<ArrayBuffer>;
  /** The sample of the first sound of each sentence. */
  starts: number[];
  /** The sample where the samples of each sentence start: `LEAD_MARGIN` before its first sound. */
  begins: number[];
  /** The time of each word, when the voice gave the word times of each sentence. */
  words: WordTime[] | null | undefined;
}

/** The places of a cue that is paced, without its samples: the same numbers as `Paced`, for a
 * clock that needs no audio (#1362). */
export interface PacedTimes {
  /** The sample of the first sound of each sentence. */
  starts: number[];
  /** The sample where the samples of each sentence start: `LEAD_MARGIN` before its first sound. */
  begins: number[];
  /** The number of samples of the paced cue. */
  length: number;
  /** The time of each word, when the voice gave the word times of each sentence. */
  words: WordTime[] | null | undefined;
}

/** The places of a cue whose sentences have the sound `spans[k]` (samples `[start, end)` of the
 * sentence k, at `rate`): each sentence takes `LEAD_MARGIN` before its first sound and
 * `TRAIL_MARGIN` after its last sound, and the sentences go one after the other with `pause`
 * seconds from the last sound of one to the first sound of the next. A pause shorter than the two
 * margins is the two margins. `times[k]`, when given, is the time of each word of sentence k in
 * its own sound: each moves with its sentence, and stays inside its span. `pacedSpeech` fills the
 * samples of these places; the predicted clock of `aula check` (`predictAulaVoice`) reads them
 * with no audio. */
export function paceSpans(
  spans: readonly Span[],
  rate: number,
  pause: number,
  times?: readonly (readonly WordTime[])[] | null | undefined,
): PacedTimes {
  const lead = Math.round(LEAD_MARGIN * rate);
  const trail = Math.round(TRAIL_MARGIN * rate);
  const gap = Math.max(0, Math.round(pause * rate) - lead - trail);
  const starts: number[] = [];
  let length = 0;
  for (const [k, span] of spans.entries()) {
    if (k > 0) length += gap;
    starts.push(length + lead);
    length += lead + span.end - span.start + trail;
  }
  const words =
    times?.flatMap((sentence, k) => {
      const span = spans[k] ?? { start: 0, end: 0 };
      const at = starts[k] ?? 0;
      const move = (seconds: number): number =>
        (at + Math.min(Math.max(Math.round(seconds * rate), span.start), span.end) - span.start) / rate;
      return sentence.map((word) => ({ text: word.text, start: move(word.start), end: move(word.end) }));
    }) ?? null;
  return { starts, begins: starts.map((start) => start - lead), length, words };
}

/** The speech of a cue from the audio of each of its sentences (`sounds[k]`, at `rate`): each sound
 * kept from `LEAD_MARGIN` before its span of sound (`soundSpan`) to `TRAIL_MARGIN` after it, with
 * silence where the audio is shorter, one after the other with `pause` seconds from the last sound
 * of one to the first sound of the next. A pause shorter than the two margins is the two margins.
 * The outer 10 ms of each margin fade in or out, so the cut does not click; no sample of a span
 * changes. `times[k]`, when given, is the time of each word of sentence k in `sounds[k]`: each
 * moves with its sentence, and stays inside its span. A sentence with no sound is an error that
 * names it (`texts[k]`). */
export function pacedSpeech(
  sounds: readonly Float32Array[],
  rate: number,
  pause: number,
  texts: readonly string[],
  times?: readonly (readonly WordTime[])[] | null | undefined,
): Paced {
  const spans = sounds.map((sound, k) => {
    const span = soundSpan(sound, rate);
    if (!span) throw new Error(`the voice gave no sound for the sentence ${JSON.stringify(texts[k] ?? "")}`);
    return span;
  });
  const { starts, begins, length, words } = paceSpans(spans, rate, pause, times);
  const lead = Math.round(LEAD_MARGIN * rate);
  const trail = Math.round(TRAIL_MARGIN * rate);
  const samples = new Float32Array(length);
  const fade = frameOf(rate);
  for (const [k, span] of spans.entries()) {
    const sound = sounds[k] ?? new Float32Array();
    const at = (starts[k] ?? 0) - lead;
    const from = Math.max(0, span.start - lead);
    const to = Math.min(sound.length, span.end + trail);
    samples.set(sound.subarray(from, to), at + from - (span.start - lead));
    const end = at + lead + span.end - span.start + trail;
    for (let i = 0; i < fade; i++) {
      samples[at + i] = (samples[at + i] ?? 0) * (i / fade);
      samples[end - 1 - i] = (samples[end - 1 - i] ?? 0) * (i / fade);
    }
  }
  return { samples, starts, begins, words };
}

/** Samples of one frame of the level scan: 10 ms at `rate`. */
const frameOf = (rate: number): number => Math.round(rate / 100);
/** A frame is sound when its RMS level is above -40 dBFS. */
const SOUND = 10 ** (-40 / 20);

/** The span of sound of `piece` at `rate`: from the start of its first 10 ms frame above -40 dBFS
 * RMS to the end of its last one (a last frame that is shorter counts too). None when no frame is
 * sound. */
export function soundSpan(piece: Float32Array, rate: number): Span | null | undefined {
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
