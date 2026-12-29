// Who did something: one form on each page. A long email is cut, so that what is beside it stays on its line.
import type { DoneBy } from "./generated/contract.ts";
import { Marked } from "./marked.tsx";
import { dayTime, shortTime } from "./page-texts.ts";

/** The email of a person. It takes the width that is left, and its title is the full email. */
export function Person({
  email,
  words,
}: {
  readonly email: string;
  /** The words of the search of the list. */
  readonly words?: readonly string[] | null | undefined;
}) {
  return (
    <span className="block min-w-0 truncate" title={email}>
      <Marked text={email} words={words} />
    </span>
  );
}

/** "Closed by ana@example.com · 18 Dec, 14:05". `what` is the word before "by". */
export function DoneByLine({
  what,
  by: { person, time },
  words,
}: {
  readonly what: string;
  readonly by: DoneBy;
  /** The words of the search of the list. */
  readonly words?: readonly string[] | null | undefined;
}) {
  return (
    <span className="flex max-w-full min-w-0 whitespace-pre">
      {`${what} by `}
      <Person email={person} words={words} />
      {" · "}
      <time dateTime={time} title={shortTime(time)}>
        {dayTime(time)}
      </time>
    </span>
  );
}
