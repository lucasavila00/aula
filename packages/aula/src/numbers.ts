// The numbers in the message of a rule or of an error: aula and its commands write each number in the same form.

import { engine } from "./run-engine.ts";

/** A count for a person: `1,000`. `number` is a whole number, 0 or more. */
export function count(number: number): string {
  return engine().countText(number);
}

/** A length of time for a person: `12.4 s`, with `digits` digits after the point. From a minute, it is in whole seconds:
 * `4 min 12 s`. */
export function durationText(seconds: number, digits: number): string {
  return engine().durationText(seconds, digits);
}
