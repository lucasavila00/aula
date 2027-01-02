// A text of a row, with the words that the search of its list found.
import { partsOf, type SearchWord } from "./search.ts";

export function Marked({
  text,
  words,
}: {
  readonly text: string;
  /** The words of the search. */
  readonly words?: readonly SearchWord[] | null | undefined;
}) {
  if (words == null || words.length === 0) return text;
  return partsOf(text, words).map((part, at) =>
    part.found ? (
      <mark key={at} className="rounded-xs bg-kumo-warning/18 text-kumo-default">
        {part.text}
      </mark>
    ) : (
      part.text
    ),
  );
}
