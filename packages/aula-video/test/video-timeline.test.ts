// The text of the model of a video (`aula timeline`): the items, the findings under their items, the
// notes, the pace and the count line.

import { expect, test } from "vitest";

import { AulaChapter, AulaVideo, DEFAULT_VOICE, m, say } from "@beff/aula-core";
import {
  chapterNarration,
  narrationScript,
  timeline,
  videoPace,
  type ChapterText,
  type Narration,
  type Pace,
  type Diagnostic,
} from "@beff/aula-core/text";
import { chapterIndexes } from "../src/check.ts";
import { error } from "@beff/aula-core/run";

import {
  countLine,
  findingsOf,
  formatDuration,
  formatTimeline,
  notesOf,
  warningsAsErrors,
} from "../src/timeline-text.ts";
import { itemAt, type ChapterTimeline, timelineItem, type VideoTimeline } from "../src/video-timeline.ts";
import { resolvedVideo } from "@beff/aula-core/test-inputs";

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
    narrationScript({ titleParts: [{ text: projectTitle }], theme: m.theme, language: "en" }, [text])[1] ?? [];
  const spoken = cues.map((cue) => ({
    samples: Math.max(cue.words.length, 1) * 1000,
    starts: Float64Array.from(cue.words, (_, i) => i * 0.5),
  }));
  return chapterNarration(cues, spoken, 1000);
}

/** The chapter `name` of `text` on `narration` (none: not timed), with no findings. */
function chapterOf(text: ChapterText, narration: Narration | undefined | null, name: string): ChapterTimeline {
  return {
    name,
    heading: text.heading,
    file: "chapter.ts",
    metaphor: text.metaphor,
    camera: "drift",
    seconds: narration == null ? null : narration.endFrame / narration.sampleRate,
    findings: [],
    notes: [],
    items: timeline(narration, text, []).map(timelineItem),
    pace: null,
  };
}

/** The model of `chapters`, with the paces `paces`. */
function model(chapters: readonly ChapterTimeline[], paces: readonly (Pace | null | undefined)[]): VideoTimeline {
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
    chapters: chapters.map((c, i) => ({ ...c, pace: paces[i] ?? c.pace })),
    video: null,
  };
}

/** A warning at line `line` of chapter.ts. */
const warning = (message: string, line: number): Diagnostic => ({
  severity: "warning",
  code: "test",
  message,
  location: { file: "chapter.ts", line, col: 3 },
  source: "the source line",
  stack: [],
  related: [],
  hint: "a hint",
});

test("the chapter view has its items with their lines, seconds and notes, and the count line", () => {
  const text = sampleText();
  const narration = narrate("How speech is made", text);
  const chapter = chapterOf(text, narration, "01-a");
  const lines = formatTimeline(model([chapter], [])).split("\n");
  const at = lines.indexOf("## 01-a");
  expect(lines.slice(at, at + 7)).toEqual([
    "## 01-a",
    "Metaphor: a sentence of bars",
    "Camera: drift",
    `The teacher (${(chapter.seconds ?? 0).toFixed(1)} s)  chapter.ts`,
    `   10 ${(chapter.items[0]?.seconds ?? 0).toFixed(1).padStart(6)}s paragraph`,
    "        mechanism: the sentence splits into sounds",
    "        sources: notes.txt",
  ]);
  expect(lines).toContain(
    `   11 ${(chapter.items[1]?.seconds ?? 0).toFixed(1).padStart(6)}s   say  The narrator reads a sentence as a list of sounds.`,
  );
  expect(lines).toContain(
    `   12 ${(chapter.items[2]?.seconds ?? 0).toFixed(1).padStart(6)}s   show the sentence, then its phonemes under it (25%)`,
  );
  expect(chapter.items.map((r) => r.still)).toEqual([undefined, undefined, "L0012", undefined, undefined, "L0022"]);
  expect(lines.at(-2)).toBe("v: 0 errors, 0 warnings, 0 open moves");
});

test("a finding goes to the last item of its file at or before its line", () => {
  const items = timeline(undefined, sampleText(), []);
  expect(itemAt(items, { file: "chapter.ts", line: 13, col: 1 })).toBe(2);
  expect(itemAt(items, { file: "chapter.ts", line: 21, col: 1 })).toBe(4);
  expect(itemAt(items, { file: "chapter.ts", line: 9, col: 1 })).toBeUndefined();
  expect(itemAt(items, { file: "kit.ts", line: 13, col: 1 })).toBeUndefined();
  expect(itemAt(items, undefined)).toBeUndefined();
});

test("a finding is under its item with no source block, and with its place only when its line is not the item's", () => {
  const chapter = chapterOf(sampleText(), undefined, "01-a");
  const show = chapter.items[2];
  if (show == null) throw new Error("no show item");
  show.findings.push(warning("on the show line", 12), warning("inside the move function", 14));
  chapter.findings.push(
    error("AulaChapter: no metaphor", { code: "test", location: { file: "chapter.ts", line: 1, col: 1 } }),
  );
  const video = {
    ...model([chapter], []),
    findings: [error("the fonts are missing", { code: "test" })],
    errors: 2,
    warnings: 2,
  };
  const text = formatTimeline(video);
  expect(text).toContain(
    [
      "   12       -   show the sentence, then its phonemes under it (25%)",
      "              warning[test]: on the show line",
      "                = hint: a hint",
      "              warning[test]: inside the move function",
      "                --> chapter.ts:14:3",
      "                 = hint: a hint",
      "   20       - paragraph",
    ].join("\n"),
  );
  expect(text).not.toContain("the source line");
  // A finding of the chapter is under the chapter line, one of the video under the header.
  expect(text).toContain("The teacher  chapter.ts\n              error[test]: AulaChapter: no metaphor\n");
  expect(text).toMatch(/^# How speech is made\n\nbars for phonemes\n {14}error\[test\]: the fonts are missing\n/);
  // With no timing there is no pace.
  expect(text).not.toContain("Pace");
  expect(text.endsWith("\nv: 2 errors, 2 warnings, 0 open moves\n")).toBe(true);
  expect(findingsOf(video).map((d) => d.message)).toEqual([
    "the fonts are missing",
    "AulaChapter: no metaphor",
    "on the show line",
    "inside the move function",
  ]);
  expect(countLine(video)).toBe("v: 2 errors, 2 warnings, 0 open moves");
});

test("warningsAsErrors turns each warning of the model into an error, counts included, notes unchanged (#1409)", () => {
  const chapter = chapterOf(sampleText(), undefined, "01-a");
  const show = chapter.items[2];
  if (show == null) throw new Error("no show item");
  show.findings.push(warning("on the show line", 12));
  chapter.findings.push(warning("on the chapter", 1));
  chapter.notes.push({ word: "vello", kind: "unknown", reading: "vˈɛlQ", uses: 1, place: null });
  const video: VideoTimeline = {
    ...model([chapter], []),
    findings: [warning("on the video", 1), error("already an error", { code: "test" })],
    notes: [{ word: "aula", kind: "unknown", reading: "ˈɔːlə", uses: 1, place: null }],
    errors: 1,
    warnings: 3,
    others: { errors: 1, warnings: 2 },
  };
  const strict = warningsAsErrors(video);
  expect(strict.errors).toBe(4);
  expect(strict.warnings).toBe(0);
  expect(strict.others).toEqual({ errors: 3, warnings: 0 });
  expect(findingsOf(strict).map((d) => d.severity)).toEqual(["error", "error", "error", "error"]);
  expect(findingsOf(strict).map((d) => d.code)).toEqual(["test", "test", "test", "test"]);
  expect(countLine(strict)).toBe("v: 4 errors, 0 warnings, 0 open moves");
  // Notes are not findings: they are the same list, untouched.
  expect(notesOf(strict)).toEqual(notesOf(video));
  // The model it was given is unchanged.
  expect(video.errors).toBe(1);
  expect(video.warnings).toBe(3);
  expect(findingsOf(video)[0]?.severity).toBe("warning");
});

test("a part of a chapter (<chapter>:<line>) has no pace", () => {
  const text = sampleText();
  const narration = narrate("How speech is made", text);
  const chapter = { ...chapterOf(text, narration, "01-a"), line: 21 };
  expect(formatTimeline(model([chapter], [null]))).not.toContain("Pace");
});

test("formatDuration uses seconds under a minute and min s above", () => {
  expect(formatDuration(12.4)).toBe("12.4 s");
  expect(formatDuration(252)).toBe("4 min 12 s");
  // Rounding goes to whole seconds first: never a part of 60 seconds.
  expect(formatDuration(119.6)).toBe("2 min 0 s");
});

test("title is not a chapter argument", () => {
  const video = resolvedVideo(
    AulaVideo({
      id: "t",
      music: false,
      title: say`T`,
      chapters: [AulaChapter({ id: "a", heading: say`A`, metaphor: "m", camera: "off", timeline: () => [] })],
    }),
  );
  expect(() => chapterIndexes(video, ["title"])).toThrow(
    "title is not a chapter: give a chapter id such as double-the-side",
  );
});

test("an embed item has its clip and the name of its still", () => {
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
  const chapter = chapterOf(text, narration, "01-a");
  expect(chapter.items.map((r) => [r.kind, r.text])).toEqual([
    ["paragraph", ""],
    ["say", "A clip plays."],
    ["embed", "the demo plays"],
    ["say", "Then words again."],
    ["open", "the sheet"],
  ]);
  expect(chapter.items[2]?.clip).toEqual({ path: "clips/demo.mp4", length: "2.0 s" });
  expect(chapter.items[2]?.still).toBe("E0007");
  expect(formatTimeline(model([chapter], []))).toMatch(
    /^ +7 +\d+\.\ds   embed the demo plays \(clips\/demo\.mp4, 2\.0 s\)$/m,
  );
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
  const chapters = [chapterOf(text, narration, "01-a"), chapterOf(text, narration, "02-b")];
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
  const json: unknown = JSON.parse(JSON.stringify(project));
  expect(json).toMatchObject({
    title: "How speech is made",
    chapters: [
      { name: "01-a", camera: "drift", pace: chapterPace("a.ts", 12) },
      { name: "02-b", camera: "drift", pace: chapterPace("b.ts", 18) },
    ],
    video: { words: 30, wordsAMinute: 75, longestStill: chapterPace("a.ts", 12).longestStill },
  });
  // A chapter that the narrator did not count has no pace.
  expect(formatTimeline(model([chapterOf(text, narration, "01-a")], []))).toContain(
    "Pace: none (the narrator did not count the words)",
  );
});
