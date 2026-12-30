// The old and the new text of a sentence in parts, as the server gives them: here with one change.
import type { ChangeSpan } from "../../../aula-cloud-client/src/generated/contract.ts";

/** The number of the first words that `one` and `other` have. */
const same = (one: readonly string[], other: readonly string[]): number => {
  const at = one.findIndex((word, index) => word !== other[index]);
  return at === -1 ? one.length : at;
};

export function spansOf(
  before: string,
  after: string,
): { before: readonly ChangeSpan[]; after: readonly ChangeSpan[] } {
  const [old, now] = [before, after].map((text) => text.split(/(?<=\s)|(?=\s)/));
  if (old == null || now == null) throw new Error("no text");
  const start = same(old, now);
  const end = same(old.slice(start).toReversed(), now.slice(start).toReversed());
  const parts = (words: readonly string[]): readonly ChangeSpan[] =>
    [
      { text: words.slice(0, start).join(""), changed: false },
      { text: words.slice(start, words.length - end).join(""), changed: true },
      { text: words.slice(words.length - end).join(""), changed: false },
    ].filter(({ text }) => text !== "");
  return { before: parts(old), after: parts(now) };
}
