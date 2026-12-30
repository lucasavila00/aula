// The part of a sentence of a video that a row shows: about three lines on a computer and on a phone. No I/O and no React.
import type { ChangeSpan } from "./generated/contract.ts";
import { matches } from "./search.ts";

/** The letters of three lines. */
const LETTERS = { computer: 280, phone: 110 };
export type Width = keyof typeof LETTERS;
/** The letters that stay beside a change, at each side. */
const NEAR = 48;
/** A cut hides this number of letters or more. */
const LEAST = 24;

/** The old and the new text of a changed sentence, or the one text of another sentence. */
export type Sides = readonly (readonly ChangeSpan[])[];

export interface CutSentence {
  readonly sides: Sides;
  /** A part of the sentence does not show. */
  readonly cut: boolean;
}

export const textOfSpans = (spans: readonly ChangeSpan[]): string => spans.map(({ text }) => text).join("");

/** A part of the words that did not change: from the letter `start` to the letter `end`. */
interface Part {
  readonly start: number;
  readonly end: number;
}

/** The words that did not change, which both sides have, and where in them a side has other words. */
function sameOf(sides: Sides): { readonly same: string; readonly changes: readonly number[] } {
  const changes = sides.flatMap((spans) => {
    let at = 0;
    return spans.flatMap(({ text, changed }) => {
      if (changed) return [at];
      at += text.length;
      return [];
    });
  });
  const same = textOfSpans((sides[0] ?? []).filter(({ changed }) => !changed));
  return { same, changes: changes.toSorted((a, b) => a - b) };
}

/** The parts of `same` that are far from each change. Each one starts and ends between two words. */
function farFrom(same: string, changes: readonly number[]): readonly Part[] {
  const edges = [null, ...changes, null];
  return edges.slice(1).flatMap((after, index) => {
    const before = edges[index];
    const start = before == null ? 0 : same.indexOf(" ", before + NEAR);
    const end = after == null ? same.length : same.lastIndexOf(" ", after - NEAR) + 1;
    return start !== -1 && end - start >= LEAST ? [{ start, end }] : [];
  });
}

/** `spans` with "…" in the place of each of the parts `hidden`. A part is always in one span: no change is in it. */
function without(spans: readonly ChangeSpan[], hidden: readonly Part[]): readonly ChangeSpan[] {
  let at = 0;
  return spans.map(({ text, changed }) => {
    if (changed) return { text, changed };
    const from = at;
    at += text.length;
    let shown = "";
    let next = from;
    for (const { start, end } of hidden) {
      if (start < from || end > at || start < next) continue;
      shown += `${text.slice(next - from, start - from)}${start === 0 ? "… " : end === at ? " …" : " … "}`;
      next = end;
    }
    return { text: shown + text.slice(next - from), changed };
  });
}

/** Where the first `most` letters of `text` end, after a word. */
function endOf(text: string, most: number): number {
  if (text.length <= most + LEAST) return text.length;
  const space = text.lastIndexOf(" ", most);
  return space === -1 ? most : space;
}

function cutTo(sides: Sides, width: Width): CutSentence {
  const { same, changes } = sameOf(sides);
  const end = endOf(same, LETTERS[width]);
  const hidden =
    changes.length > 0 ? farFrom(same, changes) : end < same.length ? [{ start: end, end: same.length }] : [];
  return hidden.length === 0
    ? { sides, cut: false }
    : { sides: sides.map((spans) => without(spans, hidden)), cut: true };
}

const finds = (word: string, spans: readonly ChangeSpan[]): boolean => matches([word], [textOfSpans(spans)]);

/** What `width` shows of a sentence. A change and the words beside it always show, and both sides show the same part. When
 * the search `words` finds a word only in the part that is cut, all of the sentence shows. */
export function cutSentence(sides: Sides, width: Width, words: readonly string[] | null | undefined): CutSentence {
  const short = cutTo(sides, width);
  const hides = (words ?? []).some((word) =>
    sides.some((spans, at) => finds(word, spans) && !finds(word, short.sides[at] ?? [])),
  );
  return hides ? { sides, cut: false } : short;
}
