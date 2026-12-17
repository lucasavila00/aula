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
  type Report,
  type TimelineItem,
  type TimedChapter,
  type TimedParagraph,
  AulaThumbnail,
  videoRun,
} from "@beff/aula";
import { chapterNarration, getG2pMemoized, narrationScript, type ScriptCue } from "aula-engine";

import { rules } from "../../src/rules/index.ts";
import { fastChapter, heldPictureSpeech, longParagraph, textBrief } from "../../src/rules/clock.ts";
import { lazy, resolvedVideo } from "../test-inputs.ts";
import { nodeEngine } from "@beff/aula/node";

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());

const theme: m.ThemePart = {
  ruleSet: rules,
  picture: { background: "#000000", heading: "#FFFFFF", accent: "#FFFF00", docked: "#888888" },
  page: { slides: false },
};

/** A fake narration of `cues` at 1000 samples a second: each word takes 0.3 s. */
function narrate(cues: readonly ScriptCue[]) {
  const spoken = cues.map((cue) => ({
    samples: cue.words.length * 300,
    words: Uint32Array.from(cue.words, (_, i) => i * 300),
  }));
  return chapterNarration(engine, cues, spoken, 1000);
}

/** The messages of a draw of a one-chapter video with this timeline on the fake narration. */
async function drawn(timeline: () => TimelineItem[]): Promise<string[]> {
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "clock",
      music: false,
      title: say`Clock`,
      theme,
      chapters: [lazy(AulaChapter({ id: "clock", heading: say`Clock`, metaphor: "a clock", camera: "off", timeline }))],
    }),
  );
  const read = readChapter(project, 1, {});
  if (read.value == null) throw new Error("the chapter did not read");
  const narration = narrate(narrationScript(engine, project, [read.value])[1] ?? []);
  return renderChapter(project, 1, { narration, lint: true }).diagnostics.map((d) => `${String(d.code)}: ${d.message}`);
}

test("a move longer than its say makes the narration wait, with a warning at the move", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(
    await drawn(() => [
      paragraph({}, {}),
      say`A slow build.`,
      show`the square builds slowly``6s`((s) => {
        s.play(m.Create(m.Square()));
        s.wait();
        s.play(m.FadeIn(m.Circle()));
      }),
      say`Then it stays.`,
    ]),
  ).toEqual([expect.stringMatching(/^narration-waits: the narration waits \d\.\d s for this move$/)]);
});

/** The findings of a fade of 0.3 s on a say of 6 s; `item` makes its show. */
const fade = async (item: (move: (s: m.Scene) => void) => TimelineItem) =>
  await drawn(() => [
    paragraph({}, {}),
    say`A square fades in on the left, and then a circle grows beside it on the right of the screen.`,
    item((s) => s.play(m.FadeIn(m.Square(), { runTime: 0.3 }))),
    say`It stays.`,
  ]);

test("a move much slower than its Manim length is a warning", async () => {
  await using run = await videoRun(await nodeEngine());
  // A quarter of 6 s is 1.5 s, for a fade of 0.3 s.
  expect(await fade((move) => show`a square``25%`(move))).toEqual([
    "slow-move: this move runs 1.5 s, 5.0 times its 0.3 s in Manim: it moves slowly",
  ]);
  // 10% is 0.6 s: no warning.
  expect(await fade((move) => show`a square``10%`(move))).toEqual([]);
});

test("a text that leaves soon after its move shows it is a warning; one that stays is not", async () => {
  await using run = await videoRun(await nodeEngine());
  const brief = await drawn(() => {
    const word = m.Text("cash flows");
    return [
      paragraph({}, {}),
      say`Cash.`,
      show`the word``100%`((s) => s.play(m.Write(word))),
      say`Then it leaves the screen.`,
      show`it leaves``25%`((s) => s.play(m.FadeOut(word))),
    ];
  });
  expect(brief.filter((d) => d.startsWith("text-brief"))).toEqual([
    expect.stringMatching(/^text-brief: "cash flows" is on screen for 0\.\d s: 2 words need 2\.4 s$/),
  ]);
  const kept = await drawn(() => [
    paragraph({}, {}),
    say`Cash flows from the buyer to the seller through the bank on every single day.`,
    show`the word``25%`((s) => s.play(m.Write(m.Text("cash flows")))),
  ]);
  expect(kept.filter((d) => d.startsWith("text-brief"))).toEqual([]);
});

test("the reading time counts the words of all the texts of the move: 3 s and 0.2 s a word from 10 words", async () => {
  await using run = await videoRun(await nodeEngine());
  const out: string[] = [];
  const hooks = textBrief.create(textBrief.options);
  hooks.timedMove?.(
    {
      place: { file: "chapter.ts", line: 5, col: 1 },
      seconds: 1,
      manim: 1,
      atFloor: false,
      narrationWaits: 0,
      texts: [
        { content: "a b", words: 2, seconds: 4.9 },
        { content: "c d e f g h i j", words: 8, seconds: 5 },
      ],
    },
    (f) => out.push(f.message),
  );
  expect(out).toEqual(['"a b" is on screen for 4.9 s: 10 words need 5.0 s']);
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
  await using run = await videoRun(await nodeEngine());
  expect(findings(longParagraph, counted(46))).toEqual(["3: this paragraph speaks 46 words (14 s) with no pause"]);
  expect(findings(longParagraph, counted(45))).toEqual([]);
  expect(findings(longParagraph, counted(undefined))).toEqual([]);
});

test("a chapter of more than 185 words a minute", async () => {
  await using run = await videoRun(await nodeEngine());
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
  await using run = await videoRun(await nodeEngine());
  expect(findings(heldPictureSpeech, held(true, 18))).toEqual([
    "6: this picture holds for 16 s of speech across 2 spoken lines",
  ]);
  expect(findings(heldPictureSpeech, held(true, 15))).toEqual([]);
  expect(findings(heldPictureSpeech, held(false, 18))).toEqual([]);
});
