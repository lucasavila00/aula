import { describe, expect, test } from "vitest";

import { barStep, clock, chapterAt } from "./timeline.ts";

describe("timeline", () => {
  test("clock", () => {
    expect(clock(0)).toBe("0:00");
    expect(clock(61.9)).toBe("1:01");
    expect(clock(-3)).toBe("0:00");
  });

  test("the chapter at a second", () => {
    const chapters = [0, 3, 5].map((start) => ({ title: "", start }));
    expect(chapterAt(chapters, 0)).toBe(0);
    expect(chapterAt(chapters, 4)).toBe(1);
    expect(chapterAt(chapters, 99)).toBe(2);
    expect(chapterAt([], 1)).toBe(0);
  });

  test("the seek bar shows the played part in whole pixels", () => {
    expect(barStep(0.5, 600)).toBe(300);
    expect(barStep(1 / 7, 600)).toBe(86);
    expect(barStep(-1, 600)).toBe(0);
    expect(barStep(2, 600)).toBe(600);
  });
});
