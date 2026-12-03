import { describe, expect, test } from "vitest";

import { bar, clock, chapterAt } from "./timeline.ts";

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

  test("the seek bar shows the played part", () => {
    expect(bar(5, 10)).toBe("linear-gradient(to right, #fff 50%, #ffffff26 50%)");
    expect(bar(0, 0)).toBe("linear-gradient(to right, #fff 0%, #ffffff26 0%)");
  });
});
