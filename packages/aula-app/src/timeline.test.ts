import { describe, expect, test } from "vitest";

import { bar, clock, chapterAt } from "./timeline.ts";

describe("timeline", () => {
  test("clock", () => {
    expect(clock(0)).toBe("0:00");
    expect(clock(61.9)).toBe("1:01");
    expect(clock(-3)).toBe("0:00");
  });

  test("the chapter at a second", () => {
    const chapters = [0, 3, 5].map((start) => ({ title: "", start, complete: true }));
    expect(chapterAt(chapters, 0)).toBe(0);
    expect(chapterAt(chapters, 4)).toBe(1);
    expect(chapterAt(chapters, 99)).toBe(2);
    expect(chapterAt([], 1)).toBe(0);
  });

  test("the seek bar shows the played part and the ready spans", () => {
    expect(bar(5, 10, [[0, 2]])).toBe(
      "linear-gradient(to right, #fff 50%, transparent 50%), " +
        "linear-gradient(to right, #ffffff26 0%, #ffffff26 0%, #ffffff70 0% 20%, #ffffff26 20%, #ffffff26 100%)",
    );
  });
});
