// The clock of the tests: its time is what `now` gives, and nothing waits.
import type { Clock } from "aula-engine/capability";

/** A clock at the time of `now`, in milliseconds, for `now` and `wall`. */
export function fakeClock(now: () => number): Clock {
  return {
    now,
    wall: now,
    after: () => ({ [Symbol.dispose]: () => undefined }),
  };
}
