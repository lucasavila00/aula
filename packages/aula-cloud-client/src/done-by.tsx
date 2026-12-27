// Who did something: one form on each page. A long email is cut, so that what is beside it stays on its line.
import type { DoneBy } from "./generated/contract.ts";
import { dayTime, shortTime } from "./page-texts.ts";

/** The email of a person. It takes the width that is left, and its title is the full email. */
export function Person({ email }: { readonly email: string }) {
  return (
    <span className="block min-w-0 truncate" title={email}>
      {email}
    </span>
  );
}

/** "Closed by ana@example.com · 18 Dec, 14:05". `what` is the word before "by". */
export function DoneByLine({ what, by: { person, time } }: { readonly what: string; readonly by: DoneBy }) {
  return (
    <span className="flex max-w-full min-w-0 whitespace-pre">
      {`${what} by `}
      <Person email={person} />
      {" · "}
      <time dateTime={time} title={shortTime(time)}>
        {dayTime(time)}
      </time>
    </span>
  );
}
