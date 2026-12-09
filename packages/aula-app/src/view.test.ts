import { describe, expect, test } from "vitest";

import { placeState, seekText } from "./view.ts";

describe("the seek bar in words (#1025)", () => {
  const moment = {
    ready: [
      { start: 0, end: 6 },
      { start: 12, end: 16 },
    ],
    making: { start: 6, end: 8, wait: { kind: "speak", chapter: 1, done: 1, total: 3 } as const },
  };

  test("the tooltip says the state of a place: ready, being made, or not made yet", () => {
    expect(placeState(moment, 1)).toBe("Ready");
    expect(placeState(moment, 13)).toBe("Ready");
    expect(placeState(moment, 7)).toBe("Making the speech of chapter 1… 1/3 cues");
    expect(placeState(moment, 9)).toBe("Not made yet");
    expect(placeState({ ...moment, making: null }, 7)).toBe("Not made yet");
  });

  test("the slider text says how far ready sound goes from the position", () => {
    expect(seekText(80, 365, 130)).toBe("1:20 of 6:05, ready to 2:10");
    expect(seekText(80, 365, 80)).toBe("1:20 of 6:05, not ready");
  });
});
