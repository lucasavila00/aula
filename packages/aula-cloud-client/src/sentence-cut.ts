// The part of a sentence of a video that a row shows: about three lines on a computer and on a phone. No I/O and no React.
import type { ChangeSpan } from "./generated/contract.ts";

/** The letters of three lines on a computer and on a phone. */
const WIDE = 280;
const PHONE = 110;
/** The letters that stay beside a change, at each side. */
const NEAR = 48;
/** A cut hides this number of letters or more. */
const LEAST = 24;

/** Some words of the part that shows. */
interface Piece extends ChangeSpan {
  /** A phone does not have it. */
  readonly onlyWide: boolean;
}

export interface CutSentence {
  readonly pieces: readonly Piece[];
  /** The computer does not show the end of the sentence. */
  readonly endOnWide: boolean;
  /** The phone does not show it. */
  readonly endOnPhone: boolean;
  /** Where a part of the sentence does not show. Null: it is whole. */
  readonly cut: "everywhere" | "on a phone" | null | undefined;
}

export const textOfSpans = (spans: readonly ChangeSpan[]): string => spans.map(({ text }) => text).join("");

/** The words beside each change. "…" is in the place of a long part that did not change. */
function besideChanges(spans: readonly ChangeSpan[]): readonly ChangeSpan[] {
  if (spans.length < 2) return spans;
  return spans.map(({ text, changed }, at) => {
    const [first, last] = [at === 0, at === spans.length - 1];
    if (changed || text.length <= (first || last ? NEAR : 2 * NEAR) + LEAST) return { text, changed };
    const start = first ? "" : `${text.slice(0, text.lastIndexOf(" ", NEAR))} `;
    const end = last ? "" : ` ${text.slice(text.indexOf(" ", text.length - NEAR) + 1)}`;
    return { text: `${start}…${end}`, changed };
  });
}

/** Where the first `most` letters of `text` end, after a word. */
function endOf(text: string, most: number): number {
  if (text.length <= most + LEAST) return text.length;
  const space = text.lastIndexOf(" ", most);
  return space === -1 ? most : space;
}

export function cutSentence(spans: readonly ChangeSpan[]): CutSentence {
  const beside = besideChanges(spans);
  const text = textOfSpans(beside);
  const [wide, phone] = [endOf(text, WIDE), endOf(text, PHONE)];
  let start = 0;
  const pieces = beside.flatMap(({ text: words, changed }) => {
    const from = start;
    start += words.length;
    const part = (a: number, b: number, onlyWide: boolean): Piece => ({
      text: text.slice(Math.max(from, a), Math.min(start, b)),
      changed,
      onlyWide,
    });
    return [part(0, phone, false), part(phone, wide, true)].filter((piece) => piece.text !== "");
  });
  const [endOnWide, endOnPhone] = [wide < text.length, phone < text.length];
  const everywhere = endOnWide || text !== textOfSpans(spans);
  return { pieces, endOnWide, endOnPhone, cut: everywhere ? "everywhere" : endOnPhone ? "on a phone" : null };
}
