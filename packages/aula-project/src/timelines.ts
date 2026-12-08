// The two timelines of `aula check` (#934): a run with another voice than aula-voice is also
// checked on the timeline of aula-voice, because a page that cannot run the voice plays
// aula-voice. A warning that depends on the clock is in one timeline, or in both.

import type { Diagnostic } from "./diagnostics.ts";

/** The timing warnings of one timeline, and the name of its voice. */
export interface Timeline {
  voice: string;
  warnings: readonly Diagnostic[];
}

/** The place and the kind of a warning: the same in two timelines when the clock does not change
 * it. Its numbers (seconds) can differ. */
const placeOf = (d: Diagnostic): string =>
  JSON.stringify([d.code, d.location?.file, d.location?.line, d.location?.col]);

/** `d`, named as a warning of the timeline of `voice` only. */
const named = (d: Diagnostic, voice: string): Diagnostic => ({
  ...d,
  message: `${d.message} (only with the voice ${voice})`,
});

/** The warnings of `main` and of `other`. A warning that both timelines have is given once, as
 * `main` has it. A warning of one timeline only names its voice. */
export function twoTimelines(main: Timeline, other: Timeline): Diagnostic[] {
  const inMain = new Set(main.warnings.map(placeOf));
  const inOther = new Set(other.warnings.map(placeOf));
  return [
    ...main.warnings.map((d) => (inOther.has(placeOf(d)) ? d : named(d, main.voice))),
    ...other.warnings.filter((d) => !inMain.has(placeOf(d))).map((d) => named(d, other.voice)),
  ];
}
