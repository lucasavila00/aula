// The rules of the narrator's clock (#1392): the narration waits for a move, a slow move, a long
// paragraph, a fast chapter and a picture held over a long speech. The moves run on a fake
// narration (each word 0.3 s); the paragraph rules read the facts of the clock.
import { expect, test } from "vitest";

import {
  AulaChapter,
  AulaVideo,
  m,
  paragraph,
  readChapter,
  renderChapter,
  say,
  show,
  type NarrationLanguage,
  type Report,
  type TimelineItem,
  type TimedChapter,
  type TimedParagraph,
  AulaThumbnail,
  videoRun,
} from "@beff/aula";
import { chapterNarration, narrationScript, type ScriptCue } from "aula-engine";

import { rules } from "../../src/rules/index.ts";
import { fastChapter, heldPictureSpeech, longParagraph } from "../../src/rules/clock.ts";
import { EN, lazy, resolvedVideo } from "../test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

const theme: m.ThemePart = {
  rules,
  picture: { background: "#000000", heading: "#FFFFFF", accent: "#FFFF00", docked: "#888888" },
  page: { slides: false },
};

/** A fake narration of `cues` at 1000 samples a second: each word takes 0.3 s. */
function narrate(cues: readonly ScriptCue[]) {
  const spoken = cues.map((cue) => ({
    samples: cue.words.length * 300,
    words: Uint32Array.from(cue.words, (_, i) => i * 300),
    spoken: cue.words.length,
  }));
  return chapterNarration(tested, cues, spoken, 1000);
}

/** The messages of a draw of a one-chapter video with this timeline on the fake narration, in
 * the repository `language`. */
async function drawn(
  timeline: () => TimelineItem[],
  language?: NarrationLanguage | null | undefined,
): Promise<string[]> {
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "clock",
      music: false,
      title: say`Clock`,
      theme,
      chapters: [lazy(AulaChapter({ id: "clock", heading: say`Clock`, metaphor: "a clock", camera: "off", timeline }))],
    }),
    { ...EN, language: language ?? "en" },
  );
  const read = readChapter(project, 1, {});
  if (read.value == null) throw new Error("the chapter did not read");
  const narration = narrate(narrationScript(tested, project, [read.value])[1] ?? []);
  return renderChapter(project, 1, { voice: "aula/george", narration, lint: true }).diagnostics.map(
    (d) => `${String(d.code)}: ${d.message}`,
  );
}

/** The findings of a fade of 0.3 s on a say of 6 s; `item` makes its show. */
const fade = async (item: (move: (s: m.Scene) => void) => TimelineItem) =>
  await drawn(() => [
    paragraph({}, {}),
    say`A square fades in on the left, and then a circle grows beside it on the right of the screen.`,
    item((s) => s.play(m.FadeIn(m.Square(), { runTime: 0.3 }))),
    say`It stays.`,
  ]);

test("a move much slower than its Manim length is a warning", async () => {
  await using _run = await videoRun(await pageEngine());
  // A quarter of 6 s is 1.5 s, for a fade of 0.3 s.
  expect(await fade((move) => show`a square``25%`(move))).toEqual([
    "slow-move: this move runs 1.5 s, 5.0 times its 0.3 s in Manim: it moves slowly",
  ]);
  // 10% is 0.6 s: no warning.
  expect(await fade((move) => show`a square``10%`(move))).toEqual([]);
});

const at = (line: number) => ({ file: "chapter.ts", line, col: 1 });

/** A timed chapter of one paragraph of `says` (each with a move when `moved`), with the clock
 * `timed` and the pace `words` in `seconds`. */
function timedChapter(
  says: readonly boolean[],
  timed: TimedParagraph,
  pace?: { words: number; seconds: number } | null | undefined,
): TimedChapter {
  return {
    place: at(1),
    heading: "Clock",
    headingSpoken: "Clock",
    headingPlain: [],
    headingReaders: [],
    metaphor: "a clock",
    number: 1,
    count: 1,
    exists: () => true,
    paragraphs: [
      {
        place: at(3),
        notes: [],
        says: says.map((_, i) => ({
          place: at(4 + 2 * i),
          text: "A line.",
          spoken: "A line.",
          plain: [],
          readers: [],
        })),
        moves: says.flatMap((moved, i) =>
          moved ? [{ place: at(5 + 2 * i), note: "a move", timing: "25%", done: true, say: i }] : [],
        ),
        embeds: [],
      },
    ],
    pace:
      pace == null
        ? undefined
        : {
            ...pace,
            wordsAMinute: (pace.words * 60) / pace.seconds,
            silence: 0,
            silenceShare: 0,
            shots: 0,
            shotSeconds: 0,
            waits: 0,
            waitSeconds: 0,
          },
    timed: [timed],
  };
}

/** The findings of the `timedChapter` hook of `rule` on `chapter`: `line: message`. */
function findings(
  rule: typeof longParagraph | typeof fastChapter | typeof heldPictureSpeech,
  chapter: TimedChapter,
): string[] {
  const out: string[] = [];
  const report: Report = (f) => out.push(`${String((f.at ?? chapter.place)?.line)}: ${f.message}`);
  const hooks =
    rule === longParagraph
      ? longParagraph.create(longParagraph.options)
      : rule === fastChapter
        ? fastChapter.create(fastChapter.options)
        : heldPictureSpeech.create(heldPictureSpeech.options);
  hooks.timedChapter?.(chapter, report);
  return out;
}

const counted = (spokenWords: number | undefined | null) =>
  timedChapter([true], {
    ...(spokenWords == null ? {} : { spokenWords }),
    seconds: 14,
    wordTimes: false,
    says: Float64Array.of(0, 14),
  });

test("a paragraph of more than 45 spoken words; an estimate has no count and no finding", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(findings(longParagraph, counted(46))).toEqual(["3: this paragraph speaks 46 words (14 s) with no pause"]);
  expect(findings(longParagraph, counted(45))).toEqual([]);
  expect(findings(longParagraph, counted(undefined))).toEqual([]);
});

/** The `long-paragraph` code of the clock draw of a 42-word paragraph in `language`. */
async function longParagraphCodes(language: NarrationLanguage): Promise<string[]> {
  return (
    await drawn(
      () => [
        paragraph({}, {}),
        say`The square grows on the left and the circle grows on the right while the line joins both shapes and a label moves above the pair so every viewer sees the whole picture and its two parts clearly in one clear frame.`,
      ],
      language,
    )
  )
    .map((finding) => finding.split(":")[0])
    .filter((code) => code === "long-paragraph");
}

test("the language of the repository gives the long-paragraph limit: 42 words is long for pt-BR and es, not for en", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await longParagraphCodes("en")).toEqual([]);
  expect(await longParagraphCodes("pt-br")).toEqual(["long-paragraph"]);
  expect(await longParagraphCodes("es")).toEqual(["long-paragraph"]);
});

test("a chapter of more than 185 words a minute", async () => {
  await using _run = await videoRun(await pageEngine());
  const chapter = (words: number) =>
    timedChapter(
      [true],
      { spokenWords: words, seconds: 12, wordTimes: false, says: Float64Array.of(0, 12) },
      { words, seconds: 12 },
    );
  expect(findings(fastChapter, chapter(42))).toEqual(["1: this chapter speaks 210 words a minute (42 words in 12 s)"]);
  expect(findings(fastChapter, chapter(37))).toEqual([]);
  expect(
    findings(
      fastChapter,
      timedChapter([true], { spokenWords: 42, seconds: 12, wordTimes: false, says: Float64Array.of(0, 12) }),
    ),
  ).toEqual([]);
});

// Two says, a move under the first: the picture holds from 2 s to 18 s.
const held = (wordTimes: boolean, end: number) =>
  timedChapter([true, false], { spokenWords: 4, seconds: end - 2, wordTimes, says: Float64Array.of(2, 10, end) });

test("a picture that holds for more than 14 s of speech over two spoken lines, from the word times", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(findings(heldPictureSpeech, held(true, 18))).toEqual([
    "6: this picture holds for 16 s of speech across 2 spoken lines",
  ]);
  expect(findings(heldPictureSpeech, held(true, 15))).toEqual([]);
  expect(findings(heldPictureSpeech, held(false, 18))).toEqual([]);
});
