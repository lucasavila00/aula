// The timed row model: script beats and the full chapter view share one clock.

import { expect, test } from "vitest";

import { defineChapter, defineProject } from "@beff/aula-core";
import {
  chapterNarration,
  narrationScript,
  scriptBeats,
  timeline,
  type ChapterText,
  type Narration,
} from "@beff/aula-core/text";
import type { Host } from "@beff/aula-core/run";
import type { CheckClock } from "./check.ts";
import {
  formatDuration,
  formatScript,
  formatTimeline,
  loadTimed,
  movesMarkdown,
  timedChapter,
  timelineJson,
} from "./rows.ts";
import type { Pace } from "@beff/aula-core/text";

const place = (line: number) => ({ file: "chapter.ts", line, col: 1 });

/** A chapter with mechanism/sources notes, two says and their shows. */
function sampleText(): ChapterText {
  return {
    heading: "The teacher",
    headingSpoken: "The teacher",
    headingPlain: "The teacher".split(" "),
    headingReaders: "The teacher".split(" ").map(() => ({ aula: false, phonon: false })),
    metaphor: "a sentence of bars",
    place: place(1),
    paragraphs: [
      {
        place: place(10),
        notes: [
          { key: "mechanism", values: ["the sentence splits into sounds"] },
          { key: "sources", values: ["notes.txt"] },
        ],
        says: [
          {
            place: place(11),
            text: "The narrator reads a sentence as a list of sounds.",
            spoken: "The narrator reads a sentence as a list of sounds.",
            plain: "The narrator reads a sentence as a list of sounds.".split(" "),
            readers: "The narrator reads a sentence as a list of sounds."
              .split(" ")
              .map(() => ({ aula: false, phonon: false })),
          },
        ],
        moves: [
          {
            place: place(12),
            note: "the sentence, then its phonemes under it",
            timing: "25%",
            done: true,
            say: 0,
          },
        ],
        embeds: [],
      },
      {
        place: place(20),
        notes: [
          { key: "mechanism", values: ["each sound has a length"] },
          { key: "sources", values: ["notes.txt"] },
        ],
        says: [
          {
            place: place(21),
            text: "Each sound gets a length.",
            spoken: "Each sound gets a length.",
            plain: "Each sound gets a length.".split(" "),
            readers: "Each sound gets a length.".split(" ").map(() => ({ aula: false, phonon: false })),
          },
        ],
        moves: [
          {
            place: place(22),
            note: "a bar for each phoneme, its width the length",
            timing: "25%",
            done: true,
            say: 0,
          },
        ],
        embeds: [],
      },
    ],
  };
}

/** Narration of `text` with one start every 0.5 s per word. */
function narrate(projectTitle: string, text: ChapterText): Narration {
  const cues =
    narrationScript({ title: projectTitle, pauseBetweenParagraphsSeconds: 2, pauseBetweenSentencesSeconds: 1 }, [
      text,
    ])[1] ?? [];
  const spoken = cues.map((cue) => ({
    samples: Math.max(cue.words.length, 1) * 1000,
    starts: Float64Array.from(cue.words, (_, i) => i * 0.5),
  }));
  return chapterNarration(cues, spoken, 1000);
}

test("script beats list each say once with On screen notes, and skip mechanism and sources", () => {
  const text = sampleText();
  const narration = narrate("How speech is made", text);
  const beats = scriptBeats(narration, text);
  expect(beats.map((b) => b.text)).toEqual([
    "The narrator reads a sentence as a list of sounds.",
    "Each sound gets a length.",
  ]);
  expect(beats[0]?.onScreen).toEqual(["the sentence, then its phonemes under it"]);
  expect(beats[1]?.onScreen).toEqual(["a bar for each phoneme, its width the length"]);
  const script = formatScript({
    title: "How speech is made",
    storyboard: "bars for phonemes",
    chapters: [timedChapter(1, "01-the-teacher", text, "drift", narration, [])],
  });
  expect(script).toContain("On screen: the sentence, then its phonemes under it");
  expect(script).toContain("On screen: a bar for each phoneme, its width the length");
  expect(script).not.toContain("mechanism");
  expect(script).not.toContain("sources");
  expect(script).not.toContain("bars for phonemes");
  expect(script).not.toContain("paragraph");
  expect(script).toMatch(/^Video: How speech is made \(/);
  expect(script).toContain("01 The teacher (");
});

test("chapter length and full lines match the engine timeline", () => {
  const text = sampleText();
  const narration = narrate("How speech is made", text);
  const chapter = timedChapter(1, "01-the-teacher", text, "drift", narration, []);
  const engine = timeline(narration, text, []);
  expect(chapter.fullLines).toEqual(engine);
  expect(chapter.seconds).toBe(narration.endFrame / narration.sampleRate);
  expect(engine[0]).toContain(`(${chapter.seconds.toFixed(1)} s)`);
});

test("moves.md is the full chapter view and includes the words of each move", () => {
  const text = sampleText();
  const narration = narrate("How speech is made", text);
  const chapter = timedChapter(1, "01-the-teacher", text, "drift", narration, []);
  const moves = movesMarkdown(chapter);
  expect(moves).toContain("## 01-the-teacher");
  expect(moves).toContain("Metaphor: a sentence of bars\nCamera: drift\n");
  expect(moves).toContain("say  The narrator reads a sentence as a list of sounds.");
  expect(moves).toContain("show the sentence, then its phonemes under it");
  expect(moves).toBe(
    `## 01-the-teacher\nMetaphor: a sentence of bars\nCamera: drift\n${timeline(narration, text, []).join("\n")}\n`,
  );
});

test("formatDuration uses seconds under a minute and min s above", () => {
  expect(formatDuration(12.4)).toBe("12.4 s");
  expect(formatDuration(252)).toBe("4 min 12 s");
});

test("script and timeline reject title with the shared chapter error", async () => {
  const project = defineProject({
    id: "t",
    music: false,
    title: "T",
    chapters: [defineChapter({ id: "a", heading: "A", metaphor: "m", camera: "off", rows: () => [] })],
  });
  // Unused: loadTimed rejects title before it reads the host or the clock.
  const host: Host = { frames: () => [], name: () => undefined, exists: () => false };
  const narrator: CheckClock = {
    tryTime: () => Promise.reject(new Error("title is not a chapter")),
  };
  await expect(loadTimed(project, host, narrator, ["title"])).rejects.toThrow(
    "title is not a chapter: give a chapter id such as double-the-side",
  );
});

test("an embed is a script beat with its note", () => {
  const text: ChapterText = {
    heading: "Clip",
    headingSpoken: "Clip",
    headingPlain: "Clip".split(" "),
    headingReaders: "Clip".split(" ").map(() => ({ aula: false, phonon: false })),
    metaphor: "a sheet",
    place: place(1),
    paragraphs: [
      {
        place: place(5),
        notes: [],
        says: [
          {
            place: place(6),
            text: "A clip plays.",
            spoken: "A clip plays.",
            plain: "A clip plays.".split(" "),
            readers: "A clip plays.".split(" ").map(() => ({ aula: false, phonon: false })),
          },
          {
            place: place(10),
            text: "Then words again.",
            spoken: "Then words again.",
            plain: "Then words again.".split(" "),
            readers: "Then words again.".split(" ").map(() => ({ aula: false, phonon: false })),
          },
        ],
        moves: [{ place: place(11), note: "the sheet", timing: "25%", done: false, say: 1 }],
        embeds: [
          {
            place: place(7),
            note: "the demo plays",
            path: "clips/demo.mp4",
            kind: "video",
            frames: 120,
            say: 0,
          },
        ],
      },
    ],
  };
  const narration = narrate("Clip", text);
  const beats = scriptBeats(narration, text);
  expect(beats.map((b) => [b.kind, b.text])).toEqual([
    ["say", "A clip plays."],
    ["embed", "the demo plays"],
    ["say", "Then words again."],
  ]);
  const script = formatScript({
    title: "Clip",
    storyboard: "",
    chapters: [timedChapter(1, "01-clip", text, "drift", narration, [])],
  });
  expect(script).toContain("embed: the demo plays");
});

/** The pace of a chapter of 12 words in 12 s, as the engine gives it (crates/aula-engine/tests/pace.rs). */
function chapterPace(file: string, words: number): Pace {
  return {
    seconds: 12,
    words,
    wordsAMinute: words * 5,
    silence: 7,
    silenceShare: 7 / 12,
    longestParagraph: { words: 7, seconds: 3, place: { file, line: 7, col: 1 } },
    longestSilence: { seconds: 4, at: 8, place: { file, line: 13, col: 1 } },
    longestStill: { seconds: 5, at: 7, place: { file, line: 15, col: 1 } },
    shots: 2,
    shotSeconds: 5,
    meanShot: 2.5,
    waits: 1,
    waitSeconds: 1,
  };
}

test("timeline prints the pace of each chapter and of the video, and --json gives the same numbers", () => {
  const text = sampleText();
  const narration = narrate("How speech is made", text);
  const project = {
    title: "How speech is made",
    storyboard: "",
    chapters: [
      timedChapter(1, "01-a", text, "drift", narration, [], chapterPace("a.ts", 12)),
      timedChapter(2, "02-b", text, "drift", narration, [], chapterPace("b.ts", 18)),
    ],
  };
  const out = formatTimeline(project);
  expect(out).toContain(
    [
      "Pace: 60 words a minute (12 words in 12.0 s)",
      "  Longest paragraph: 7 words, 3.0 s  a.ts:7",
      "  Silence: 58% (7.0 s)",
      "  Longest silence: 4.0 s at 8.0 s  a.ts:13",
      "  Longest still picture: 5.0 s at 7.0 s  a.ts:15",
      "  Mean shot length: 2.5 s (2 shots)",
      "  Waits: 1 (1.0 s)",
    ].join("\n"),
  );
  // The video: the engine adds the chapters, and keeps the first of equal stretches.
  expect(out).toContain(
    [
      "## Pace of the video",
      "Pace: 75 words a minute (30 words in 24.0 s)",
      "  Longest paragraph: 7 words, 3.0 s  a.ts:7",
      "  Silence: 58% (14.0 s)",
      "  Longest silence: 4.0 s at 8.0 s  a.ts:13",
      "  Longest still picture: 5.0 s at 7.0 s  a.ts:15",
      "  Mean shot length: 2.5 s (4 shots)",
      "  Waits: 2 (2.0 s)",
    ].join("\n"),
  );
  const json: unknown = JSON.parse(timelineJson(project));
  expect(json).toMatchObject({
    title: "How speech is made",
    chapters: [
      { name: "01-a", camera: "drift", pace: chapterPace("a.ts", 12) },
      { name: "02-b", camera: "drift", pace: chapterPace("b.ts", 18) },
    ],
    video: { words: 30, wordsAMinute: 75, longestStill: chapterPace("a.ts", 12).longestStill },
  });
  // A chapter that the narrator did not count has no pace.
  expect(formatTimeline({ ...project, chapters: [timedChapter(1, "01-a", text, "drift", narration, [])] })).toContain(
    "Pace: none (the narrator did not count the words)",
  );
});
