import { expect, test } from "vitest";

import { DELAY, IDLE, type Loading, loading } from "./loading.ts";

/** The indicator at each frame: `frames` are [time, waiting]. */
const run = (frames: [number, boolean][]): boolean[] => {
  let state: Loading = IDLE;
  return frames.map(([time, waiting]) => {
    state = loading(state, waiting, time);
    return state.shown;
  });
};

test("a chapter that is ready: no wait, no indicator", () => {
  expect(
    run([
      [0, false],
      [16, false],
      [500, false],
    ]),
  ).toEqual([false, false, false]);
});

test("a chapter that is not ready: the indicator shows after the delay, and goes at once when it plays", () => {
  expect(
    run([
      [1000, true],
      [1000 + DELAY - 1, true],
      [1000 + DELAY, true],
      [2000, true],
      [2016, false],
    ]),
  ).toEqual([false, false, true, true, false]);
});

test("a wait shorter than the delay shows nothing", () => {
  expect(
    run([
      [0, true],
      [100, true],
      [116, false],
      [400, false],
    ]),
  ).toEqual([false, false, false, false]);
});

test("each wait counts from its own start", () => {
  // A short wait, then playback, then a new wait: the second one waits the full delay.
  expect(
    run([
      [0, true],
      [100, false],
      [200, true],
      [200 + DELAY - 1, true],
      [200 + DELAY, true],
    ]),
  ).toEqual([false, false, false, false, true]);
});
