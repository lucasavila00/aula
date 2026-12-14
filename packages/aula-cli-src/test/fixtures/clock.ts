// The clock of the tests: the time stands still, and `pause` lets only the promise jobs run.
export const stillClock = {
  now: (): number => 0,
  timeout: (): AbortSignal => new AbortController().signal,
  pause: (): Promise<void> => Promise.resolve(),
};
