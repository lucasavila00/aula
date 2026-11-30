import { describe, expect, test } from "vitest";

import { range } from "./server.ts";
import { Build, chapterMeta, wav } from "./stream.ts";

describe("lonim web", () => {
  test("byte ranges", () => {
    expect(range("0-1", 10)).toEqual([0, 1]);
    expect(range("4-", 10)).toEqual([4, 9]);
    expect(range("-3", 10)).toEqual([7, 9]);
    expect(range("5-100", 10)).toEqual([5, 9]);
    expect(range("10-", 10)).toBeNull();
    expect(range("x-", 10)).toBeNull();
    expect(range("0-0", 0)).toBeNull();
  });

  test("a seek builds its chapter next, then the rest in order", () => {
    const build = new Build();
    build.start(["Title", "One", "Two", "Three"], [2, 2, 2, 2], ["T", "1", "2", "3"]);
    expect(build.next()).toBe(0);
    build.built(0, 3, "{}");
    build.seek(6); // chapter 2: 5 to 7 s, after chapter 0's real 3 s
    expect(build.next()).toBe(2);
    build.built(2, 2, "{}");
    expect(build.next()).toBe(3);
    build.built(3, 2, "{}");
    expect(build.next()).toBe(1);
    const progress = build.progress();
    expect(progress.duration).toBe(9);
    expect(progress.ready).toEqual([
      [0, 3],
      [5, 9],
    ]);
    expect(progress.chapters?.[2]).toEqual({ title: "Two", start: 5, ready: true });
  });

  test("chapter meta places one chapter; wav header and samples", () => {
    const meta = chapterMeta(
      {
        sample_rate: 24000,
        cues: [{ text: "One", start_frame: 0, end_frame: 10 }],
        chapters: [{ first_cue: 0, start_frame: 0 }],
      },
      1,
      3,
    );
    expect(meta.chapters).toEqual([{ first_cue: 0 }, { first_cue: 0, start_frame: 0 }, { first_cue: 1 }]);
    const data = wav(new Float32Array([0, 1, -2]));
    expect(data.length).toBe(50);
    expect(data.readUInt32LE(24)).toBe(24000);
    expect([...data.subarray(44)]).toEqual([0, 0, 0xff, 0x7f, 0x01, 0x80]);
  });
});
