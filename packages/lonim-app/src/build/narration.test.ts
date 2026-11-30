import { describe, expect, test } from "vitest";

import type { NarratorLike } from "../capabilities.ts";
import { chapterCues, type ChapterStore, type Estimate, type NarratedChapter, narrateChapter } from "./narration.ts";

const estimate: Estimate = {
  sample_rate: 100,
  cues: [
    { text: "Title.", heading: true, heading_level: 1, kind: "title" },
    { text: "One heading.", heading: true, heading_level: 2, kind: "heading" },
    { text: "Two words.", heading: false, heading_level: 0, kind: "paragraph" },
  ],
  chapters: [
    { title: "Title", first_cue: 0, start_frame: 0, end_frame: 100 },
    { title: "One heading", first_cue: 1, start_frame: 100, end_frame: 300 },
  ],
};

/** A narrator that speaks each word as 10 samples at 10 per second, and counts its calls. */
function fakeNarrator(): NarratorLike & { calls: [string, number][] } {
  const calls: [string, number][] = [];
  return {
    calls,
    status: () => "",
    speak: (text, speed) => {
      calls.push([text, speed]);
      const words = [...text.matchAll(/\S+/g)].map((m, i) => ({ text: m[0], char: m.index, start: i, end: i + 0.5 }));
      return Promise.resolve({ samples: new Float32Array(10 * words.length).fill(0.1), sampleRate: 10, words });
    },
  };
}

function memoryStore(): ChapterStore & { kept: Map<string, NarratedChapter> } {
  const kept = new Map<string, NarratedChapter>();
  return {
    kept,
    get: (key) => Promise.resolve(kept.get(key) ?? null),
    put: (key, chapter) => {
      kept.set(key, chapter);
      return Promise.resolve();
    },
  };
}

describe("chapter narration", () => {
  test("the cues of a chapter, and whether it ends the script", () => {
    expect(chapterCues(estimate, 0)).toEqual({ cues: [estimate.cues[0]], final: false });
    expect(chapterCues(estimate, 1).final).toBe(true);
  });

  test("headings at 0.9 with their lead-in, pauses after cues except the script's last", async () => {
    const narrator = fakeNarrator();
    const chapter = await narrateChapter(narrator, memoryStore(), estimate, 1);
    expect(narrator.calls).toEqual([
      ["One heading.", 0.9],
      ["Two words.", 1],
    ]);
    const [heading, body] = chapter.meta.cues;
    // The heading: a 1.4 s lead-in (14 samples), 20 samples of speech, a 1.1 s pause (11).
    expect(heading).toMatchObject({ start_frame: 0, speech_start_frame: 14, end_frame: 34 });
    expect(heading?.words.map((w) => w.start_frame)).toEqual([14, 24]);
    // The body starts after the pause and has none after it: it ends the script.
    expect(body).toMatchObject({ start_frame: 45, speech_start_frame: 45, end_frame: 65 });
    expect(chapter.samples.length).toBe(65);
    expect(chapter.meta.chapters).toEqual([{ title: "One heading", first_cue: 0, start_frame: 0, end_frame: 65 }]);
  });

  test("a chapter whose spoken text did not change comes from the store", async () => {
    const narrator = fakeNarrator();
    const store = memoryStore();
    const once = await narrateChapter(narrator, store, estimate, 0);
    const again = await narrateChapter(narrator, store, estimate, 0);
    expect(again).toBe(once);
    expect(narrator.calls).toHaveLength(1);
  });
});
