// The model of a video (`aula timeline`, `aula check`), as the engine joins it (`video-check`):
// the items, the findings under their items, the counts, and the texts. The engine's tests
// (crates/aula-engine/src/check/tests.rs) have the texts of a timed model.

import { expect, test } from "vitest";

import { AulaChapter, AulaThumbnail, AulaVideo, DEFAULT_VOICE, m, say } from "@beff/aula";
import { runEngine } from "@beff/aula/run-engine";
import {
  error,
  type CheckedChapter,
  type CheckedVideo,
  type CheckOptions,
  type ChapterText,
  type Diagnostic,
  type Pace,
} from "aula-engine";
import { chapterIndexes } from "../src/check.ts";
import { lazy, resolvedVideo } from "./test-inputs.ts";

/** The engine of the tests. */
const { engine } = runEngine();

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

/** The chapter `name` of `text`, not timed, with `findings` and the pace `pace`. */
const chapterOf = (
  text: ChapterText,
  name: string,
  findings: Diagnostic[],
  pace: Pace | null | undefined,
): CheckedChapter => ({
  name,
  text,
  camera: "drift",
  findings,
  ...(pace == null ? {} : { pace }),
});

/** The model of `chapters`, each a target, with the findings of the video `findings`. */
const check = (chapters: CheckedChapter[], findings: Diagnostic[], more: Partial<CheckOptions>): CheckedVideo =>
  engine.videoCheck(chapters, {
    name: "v",
    title: "How speech is made",
    storyboard: "bars for phonemes",
    voice: DEFAULT_VOICE,
    findings,
    openMoves: 0,
    targets: chapters.map((_, chapter) => ({ chapter })),
    script: [],
    language: "en",
    wordData: true,
    warningsAreErrors: false,
    ...more,
  });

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

test("the chapter view has its items with their lines and notes, and the count line", () => {
  const video = check([chapterOf(sampleText(), "01-a", [], null)], [], {});
  const lines = engine.timelineText(video).split("\n");
  const at = lines.indexOf("## 01-a");
  expect(lines.slice(at, at + 7)).toEqual([
    "## 01-a",
    "Metaphor: a sentence of bars",
    "Camera: drift",
    "The teacher  chapter.ts",
    "   10       - paragraph",
    "        mechanism: the sentence splits into sounds",
    "        sources: notes.txt",
  ]);
  expect(lines).toContain("   11       -   say  The narrator reads a sentence as a list of sounds.");
  expect(lines).toContain("   12       -   show the sentence, then its phonemes under it (25%)");
  expect(video.chapters[0]?.items.map((r) => r.still)).toEqual([
    undefined,
    undefined,
    "L0012",
    undefined,
    undefined,
    "L0022",
  ]);
  expect(lines.at(-2)).toBe("v: 0 errors, 0 warnings, 0 open moves");
});

test("a finding is under its item with no source block, and with its place only when its line is not the item's", () => {
  const video = check(
    [
      chapterOf(
        sampleText(),
        "01-a",
        [
          warning("on the show line", 12),
          warning("inside the move function", 14),
          error("AulaChapter: no metaphor", { code: "test", location: { file: "chapter.ts", line: 1, col: 1 } }),
          warning("a line after the show", 13),
        ],
        null,
      ),
    ],
    [error("the fonts are missing", { code: "test" })],
    {},
  );
  const text = engine.timelineText(video);
  expect(text).toContain(
    [
      "   12       -   show the sentence, then its phonemes under it (25%)",
      "              warning[test]: on the show line",
      "                = hint: a hint",
      "              warning[test]: inside the move function",
      "                --> chapter.ts:14:3",
      "                 = hint: a hint",
      "              warning[test]: a line after the show",
      "                --> chapter.ts:13:3",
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
  expect(text.endsWith("\nv: 2 errors, 3 warnings, 0 open moves\n")).toBe(true);
  expect(engine.checkFindings(video).map((d) => d.message)).toEqual([
    "the fonts are missing",
    "AulaChapter: no metaphor",
    "on the show line",
    "inside the move function",
    "a line after the show",
  ]);
  expect(engine.countLine(video.name, video.errors, video.warnings, video.openMoves)).toBe(
    "v: 2 errors, 3 warnings, 0 open moves",
  );
});

test("warningsAreErrors turns each warning of the model into an error, counts included", () => {
  const chapters = [
    chapterOf(sampleText(), "01-a", [warning("on the show line", 12), warning("on the chapter", 1)], null),
  ];
  const findings = [warning("on the video", 1), error("already an error", { code: "test" })];
  const strict = check(chapters, findings, { warningsAreErrors: true });
  expect([strict.errors, strict.warnings]).toEqual([4, 0]);
  expect(engine.checkFindings(strict).map((d) => d.severity)).toEqual(["error", "error", "error", "error"]);
  expect(engine.checkFindings(strict).map((d) => d.code)).toEqual(["test", "test", "test", "test"]);
  const loose = check(chapters, findings, {});
  expect([loose.errors, loose.warnings]).toEqual([1, 3]);
});

test("a part of a chapter (<chapter>:<line>) has the items of its paragraph and no pace", () => {
  const video = check([chapterOf(sampleText(), "01-a", [], chapterPace("a.ts", 12))], [], {
    targets: [{ chapter: 0, line: 21, cue: 2 }],
  });
  expect(video.chapters[0]?.line).toBe(21);
  expect(video.chapters[0]?.items.map((r) => r.line)).toEqual([20, 21, 22]);
  expect(engine.timelineText(video)).not.toContain("Pace");
});

test("durations use seconds under a minute and min s above", () => {
  expect(engine.durationText(12.4)).toBe("12.4 s");
  expect(engine.durationText(252)).toBe("4 min 12 s");
  // Rounding goes to whole seconds first: never a part of 60 seconds.
  expect(engine.durationText(119.6)).toBe("2 min 0 s");
});

test("title is not a chapter argument", async () => {
  const video = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "t",
      music: false,
      title: say`T`,
      chapters: [lazy(AulaChapter({ id: "a", heading: say`A`, metaphor: "m", camera: "off", timeline: () => [] }))],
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
  const video = check([chapterOf(text, "01-a", [], null)], [], {});
  const items = video.chapters[0]?.items ?? [];
  expect(items.map((r) => [r.kind, r.text])).toEqual([
    ["paragraph", ""],
    ["say", "A clip plays."],
    ["embed", "the demo plays"],
    ["say", "Then words again."],
    ["open", "the sheet"],
  ]);
  expect(items[2]?.clip).toEqual({ path: "clips/demo.mp4", length: "2.0 s" });
  expect(items[2]?.still).toBe("E0007");
  expect(engine.timelineText(video)).toMatch(/^ +7 +- +embed the demo plays \(clips\/demo\.mp4, 2\.0 s\)$/m);
});

/** The pace of a chapter of 12 words in 12 s, as the engine gives it (crates/aula-stage/tests/pace.rs). */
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

test("the model has the pace of each chapter and of the video, and --json gives the same numbers", () => {
  const text = sampleText();
  const video = check(
    [chapterOf(text, "01-a", [], chapterPace("a.ts", 12)), chapterOf(text, "02-b", [], chapterPace("b.ts", 18))],
    [],
    {},
  );
  // The video: the engine adds the chapters, and keeps the first of equal stretches.
  expect(video.video).toMatchObject({ words: 30, wordsAMinute: 75, silence: 14, shots: 4, waits: 2 });
  const json: unknown = JSON.parse(engine.timelineJson(video));
  expect(json).toMatchObject({
    title: "How speech is made",
    chapters: [
      { name: "01-a", camera: "drift", pace: chapterPace("a.ts", 12) },
      { name: "02-b", camera: "drift", pace: chapterPace("b.ts", 18) },
    ],
    video: { words: 30, wordsAMinute: 75, longestStill: chapterPace("a.ts", 12).longestStill },
  });
});
