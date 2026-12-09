// The text of the model of a video: the chapter view, the script and the pace, from the rows of
// the engine on one clock.

import { expect, test } from "vitest";

import { AulaChapter, AulaVideo, DEFAULT_VOICE } from "@beff/aula-core";
import { chapterNarration, narrationScript, videoPace, type ChapterText, type Narration } from "@beff/aula-core/text";
import type { Pace } from "@beff/aula-core/text";
import { chapterIndexes } from "./check.ts";
import { formatChapter, formatDuration, formatScript, formatTimeline, timelineJson } from "./rows.ts";
import { type ChapterTimeline, drawnChapter, type VideoTimeline } from "./video-timeline.ts";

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

/** A video of one chapter for each of `texts`, with ids `01-a`, `02-b`, …, camera `drift`. */
function videoOf(texts: readonly ChapterText[]) {
  return AulaVideo({
    id: "v",
    music: false,
    title: "How speech is made",
    storyboard: "bars for phonemes",
    chapters: texts.map((t, i) =>
      AulaChapter({
        id: `0${String(i + 1)}-${"abc"[i] ?? "x"}`,
        heading: t.heading,
        metaphor: t.metaphor,
        camera: "drift",
        rows: () => [],
      }),
    ),
  });
}

/** The model of chapters drawn on `narration`, with the paces `paces`. */
function model(chapters: readonly ChapterTimeline[], paces: readonly (Pace | null)[] = []): VideoTimeline {
  return {
    name: "v",
    title: "How speech is made",
    storyboard: "bars for phonemes",
    voice: DEFAULT_VOICE,
    errors: 0,
    warnings: 0,
    openMoves: 0,
    others: { errors: 0, warnings: 0 },
    findings: [],
    notes: [],
    chapters: chapters.map((c, i) => ({ ...c, pace: paces[i] ?? null })),
    video: null,
  };
}

test("the script lists each say once with the notes of its moves, and skips mechanism and sources", () => {
  const text = sampleText();
  const narration = narrate("How speech is made", text);
  const script = formatScript(model([drawnChapter(videoOf([text]), 1, text, narration, [])]));
  expect(script).toContain("On screen: the sentence, then its phonemes under it");
  expect(script).toContain("On screen: a bar for each phoneme, its width the length");
  expect(script).not.toContain("mechanism");
  expect(script).not.toContain("sources");
  expect(script).not.toContain("bars for phonemes");
  expect(script).not.toContain("paragraph");
  expect(script).toMatch(/^Video: How speech is made \(/);
  expect(script).toContain("01 The teacher (");
});

test("the chapter view has its rows with their lines, seconds and notes", () => {
  const text = sampleText();
  const narration = narrate("How speech is made", text);
  const chapter = drawnChapter(videoOf([text]), 1, text, narration, []);
  expect(chapter.seconds).toBe(narration.endFrame / narration.sampleRate);
  const view = formatChapter(chapter);
  expect(view.split("\n").slice(0, 7)).toEqual([
    "## 01-a",
    "Metaphor: a sentence of bars",
    "Camera: drift",
    `The teacher (${(chapter.seconds ?? 0).toFixed(1)} s)  chapter.ts`,
    `   10 ${(chapter.rows[0]?.seconds ?? 0).toFixed(1).padStart(6)}s paragraph`,
    "        mechanism: the sentence splits into sounds",
    "        sources: notes.txt",
  ]);
  expect(view).toContain("say  The narrator reads a sentence as a list of sounds.");
  expect(view).toContain("show the sentence, then its phonemes under it (25%)");
  expect(chapter.rows.map((r) => r.still)).toEqual([undefined, undefined, "L0012", undefined, undefined, "L0022"]);
});

test("formatDuration uses seconds under a minute and min s above", () => {
  expect(formatDuration(12.4)).toBe("12.4 s");
  expect(formatDuration(252)).toBe("4 min 12 s");
});

test("title is not a chapter argument", () => {
  expect(() => chapterIndexes(videoOf([sampleText()]), ["title"])).toThrow(
    "title is not a chapter: give a chapter id such as double-the-side",
  );
});

test("an embed is a line of the script with its note", () => {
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
  const chapter = drawnChapter(videoOf([text]), 1, text, narration, []);
  expect(chapter.rows.map((r) => [r.kind, r.text])).toEqual([
    ["paragraph", ""],
    ["say", "A clip plays."],
    ["embed", "the demo plays"],
    ["say", "Then words again."],
    ["open", "the sheet"],
  ]);
  expect(chapter.rows[2]?.clip).toEqual({ path: "clips/demo.mp4", length: "2.0 s" });
  expect(chapter.rows[2]?.still).toBe("E0007");
  expect(formatScript(model([chapter]))).toContain("embed: the demo plays");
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
  const video = videoOf([text, text]);
  const chapters = [drawnChapter(video, 1, text, narration, []), drawnChapter(video, 2, text, narration, [])];
  const paces = [chapterPace("a.ts", 12), chapterPace("b.ts", 18)];
  const project = { ...model(chapters, paces), video: videoPace(paces) };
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
  expect(formatTimeline(model([drawnChapter(video, 1, text, narration, [])]))).toContain(
    "Pace: none (the narrator did not count the words)",
  );
});
