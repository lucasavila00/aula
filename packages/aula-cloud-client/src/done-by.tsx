// Who did something: one form on each page. A long email is cut, so that what is beside it stays on its line.
import type { Capabilities } from "@beff/diy";

import type { CalendarCapability } from "./capabilities.ts";
import type { DoneBy } from "./generated/contract.ts";
import { LocalTime } from "./local-time.tsx";
import { Marked } from "./marked.tsx";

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
  capabilities,
  what,
  by: { person, time },
  words,
}: {
  readonly capabilities: Capabilities<CalendarCapability>;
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
      <LocalTime capabilities={capabilities} time={time} />
    </span>
  );
}
