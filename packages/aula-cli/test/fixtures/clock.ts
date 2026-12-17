import type { Clock } from "aula-engine/capability";

// The clock of the tests: the time stands still, and `pause` lets only the promise jobs run.
export const stillClock: Clock = {
  now: () => 0,
  wall: () => 0,
  timeout: () => new AbortController().signal,
  pause: () => Promise.resolve(),
  after: () => ({ [Symbol.dispose]: () => undefined }),
};
