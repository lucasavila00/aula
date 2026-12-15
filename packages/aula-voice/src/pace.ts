// The sentences of a cue (#1009): the engine paces a cue (`paceSpeech` and `paceCue`,
// crates/aula-script/src/pace.rs); a voice speaks each sentence alone, in its own calls.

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
