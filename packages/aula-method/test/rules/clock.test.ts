// The rules of the narrator's clock (#1392): the narration waits for a move, a slow move, a long
// paragraph, a fast chapter and a picture held over a long speech. The moves run on a fake
// narration (each word 0.3 s); the paragraph rules read the facts of the clock.
import { expect, test } from "vitest";

import {
  AulaChapter,
  m,
  paragraph,
  say,
  show,
  type NarrationLanguage,
  type Report,
  type TimelineItem,
  type TimedChapter,
  type TimedParagraph,
} from "@beff/aula";
import { readChapter, renderChapter, videoRun } from "@beff/aula/commands";
import { type Diagnostic, stackHost, videoText } from "aula-engine";

import { rules } from "../../src/rules/index.ts";
import { fastChapter, heldPictureSpeech, longParagraph } from "../../src/rules/clock.ts";
import { resolvedVideo, textOf } from "@beff/aula/test";
import { chapterNarration, type ScriptCue, narrationScript, pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

const theme: m.ThemePart = {
  rules,
  picture: { background: "#000000", heading: "#FFFFFF", accent: "#FFFF00", noticeColor: "#888888" },
};

/** A fake narration of `cues` at 1000 samples a second: each word takes 0.3 s. */
function narrate(cues: readonly ScriptCue[]) {
  const spoken = cues.map((cue) => ({
    samples: cue.words.length * 300,
    words: Array.from(cue.words, (_, i) => i * 300),
    spoken: cue.words.length,
  }));
  return chapterNarration(cues, spoken, 1000);
}

/** The findings of a run of a one-chapter video with this timeline on the fake narration, in the
 * project `language`. */
async function run(
  timeline: () => TimelineItem[],
  language?: NarrationLanguage | null | undefined,
): Promise<Diagnostic[]> {
  const project = await resolvedVideo({
    title: "Clock",
    theme,
    chapters: [AulaChapter({ id: "clock", heading: say`Clock`, metaphor: "a clock", ambientMotion: "off", timeline })],
    language: language ?? "en",
  });
  const read = readChapter(project, 1, {});
  if (read.value == null) throw new Error("the chapter did not read");
  const narration = narrate(
    narrationScript(project.language, videoText(project, [textOf(project, 0), read.value], stackHost(tested)))[1] ?? [],
  );
  return renderChapter(project, 1, { narration }).diagnostics;
}

/** The messages of a run with no frames. */
const drawn = async (
  timeline: () => TimelineItem[],
  language?: NarrationLanguage | null | undefined,
): Promise<string[]> => (await run(timeline, language)).map((d) => `${String(d.code)}: ${d.message}`);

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
    headingParts: [{ text: "Clock" }],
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
          parts: [{ text: "A line." }],
        })),
        moves: says.flatMap((moved, i) =>
          moved ? [{ place: at(5 + 2 * i), note: "a move", timing: "25%", done: true, say: i }] : [],
        ),
        embeds: [],
      },
    ],
    scene: undefined,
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

/** Two sentences for each language, 42 words in all. */
const LONG_PARAGRAPH = {
  en: [
    say`The square grows on the left and the circle grows on the right while the line joins both shapes up there.`,
    say`A label moves above the pair so every viewer sees the whole picture and its two parts in one clear frame.`,
  ],
  "pt-BR": [
    say`O quadrado cresce no lado esquerdo e o círculo cresce no lado direito enquanto a linha une as duas formas no alto.`,
    say`Um texto passa por cima delas e cada pessoa vê a figura inteira e as duas partes num quadro claro.`,
  ],
  es: [
    say`El cuadrado crece en el lado izquierdo y el círculo crece en el lado derecho mientras la línea une las dos formas arriba.`,
    say`Un texto pasa encima de ellas y cada persona ve la figura entera y las partes en un cuadro.`,
  ],
} as const satisfies Record<NarrationLanguage, readonly TimelineItem[]>;

/** The `long-paragraph` code of the clock draw of a paragraph of two sentences, 42 words, in `language`. */
async function longParagraphCodes(language: NarrationLanguage): Promise<string[]> {
  return (await drawn(() => [paragraph({}, {}), ...LONG_PARAGRAPH[language]], language))
    .map((finding) => finding.split(":")[0])
    .filter((code) => code === "long-paragraph");
}

test("the language of the project gives the long-paragraph limit: 42 words is long for pt-BR and es, not for en", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await longParagraphCodes("en")).toEqual([]);
  expect(await longParagraphCodes("pt-BR")).toEqual(["long-paragraph"]);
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

/** A number from 0 to 1 that gzip cannot make smaller, the same on each run. */
const noise = (i: number, t: number): number => (Math.abs(Math.sin(i * 12.9898 + t * 78.233)) * 43758.5453) % 1;

/** A line through `points` places, with the heights of time `t`. */
const zigzag = (points: number, t: number): m.Mobject =>
  m
    .VMobject()
    .setPointsAsCorners(Array.from({ length: points }, (_, i): m.Point => [(i / points) * 8 - 4, noise(i, t)]));

/** The findings of the size of the scene of a chapter whose move is `move`: 3 s, 180 frames. */
async function sizes(move: (s: m.Scene) => void): Promise<Diagnostic[]> {
  const found = await run(() => [
    paragraph({}, {}),
    say`A line moves on the left, and then a circle grows beside it on the right of the screen.`,
    show`the line moves``50%`(move),
    say`It stays.`,
  ]);
  return found.filter((d) => d.code === "limit-scene" || d.code === "heavy-object");
}

/** The line of the call to `here`, in this file. */
const here = (): number => Number(new Error("here").stack?.split("\n")[2]?.match(/:(\d+):\d+\)?$/)?.[1]);

/** The line of the last play of `play`. */
let played = 0;

/** Plays `animation`: the line of the finding is the line of this call. */
const play = (s: m.Scene, animation: Parameters<m.Scene["play"]>[0]): void => {
  played = here() + 1;
  s.play(animation);
};

/** A line that code draws again. */
const again = (points: number) => (s: m.Scene) => {
  const t = m.ValueTracker(0);
  s.add(m.alwaysRedraw(() => zigzag(points, t.getValue())));
  play(s, t.animate.setValue(1));
};

test.each([
  [
    "code draws the shape again",
    "code draws an outline of 49 curves again, and the scene keeps \\d+ shapes of it",
    "xRange: [0, 6, 0.05]",
    again(50),
  ],
  [
    "one shape has very many points",
    "the outlines of 1 object have 29,999 curves",
    "draw fewer points",
    (s: m.Scene) => {
      play(s, m.FadeIn(zigzag(30_000, 0)));
    },
  ],
  [
    "code moves many objects one by one",
    "the scene keeps the moves of 40 objects, each one alone",
    "one animation of their group",
    (s: m.Scene) => {
      const t = m.ValueTracker(0);
      for (let i = 0; i < 40; i++) {
        s.add(m.Dot().addUpdater((dot) => dot.moveTo([noise(i, t.getValue()), noise(i + 0.5, t.getValue())])));
      }
      play(s, t.animate.setValue(1));
    },
  ],
])("a line whose objects are more than 250 KB of the scene: %s", async (_name, cause, fix, move) => {
  await using _run = await videoRun(await pageEngine());
  expect(await sizes(move)).toEqual([
    expect.objectContaining({
      severity: "warning",
      code: "heavy-object",
      message: expect.stringMatching(
        new RegExp(
          `^the objects of this line take (\\d+ KB|\\d\\.\\d MB) of the scene after gzip, and a chapter can have 1\\.0 MB: ${cause}$`,
        ),
      ),
      hint: expect.stringContaining(fix),
      location: expect.objectContaining({ line: played }),
    }),
  ]);
});

test("a scene of more than 1 MB after gzip is an error", async () => {
  await using _run = await videoRun(await pageEngine());
  expect((await sizes(again(400)))[0]).toMatchObject({
    severity: "error",
    code: "limit-scene",
    message: expect.stringMatching(
      /^this scene takes \d\.\d MB after gzip, and the limit is 1\.0 MB\. The objects of this line take (\d+ KB|\d\.\d MB): code draws an outline of 399 curves again, and the scene keeps \d+ shapes of it$/,
    ),
    location: { line: played },
  });
});
