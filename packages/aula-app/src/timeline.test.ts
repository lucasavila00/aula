import { describe, expect, test } from "vitest";

import { bar, clock, samples, chapterAt } from "./timeline.ts";

describe("timeline", () => {
  test("clock", () => {
    expect(clock(0)).toBe("0:00");
    expect(clock(61.9)).toBe("1:01");
    expect(clock(-3)).toBe("0:00");
  });

  test("the chapter at a second", () => {
    const chapters = [0, 3, 5].map((start) => ({ title: "", start, ready: true, narrated: 0, complete: true }));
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

  test("WAV samples and rate", () => {
    const bytes = new ArrayBuffer(48);
    const view = new DataView(bytes);
    view.setUint32(24, 24_000, true);
    view.setInt16(44, 16_384, true);
    view.setInt16(46, -32_768, true);
    const decoded = samples(bytes);
    expect(decoded.rate).toBe(24_000);
    expect([...decoded.samples]).toEqual([0.5, -1]);
  });
});
