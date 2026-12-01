// Each move states its timing (#397): a share of its say, or seconds. Its parts split that
// length, and the longer one wins: the picture holds, or the narration waits.
import { expect, test } from "vitest";

import {
  checkChapter,
  defineChapter,
  defineProject,
  m,
  paragraph,
  readChapter,
  renderChapter,
  say,
  show,
} from "./index.ts";
import type { Row } from "./index.ts";
import { chapterNarration, narrationScript, type ScriptCue } from "./text.ts";

const theme: m.Theme = {
  background: "#000000",
  heading: "#FFFFFF",
  accent: "#FFFF00",
  docked: "#888888",
  headingSize: 52,
  kickerSize: 20,
  dockedSize: 24,
  numberSize: 16,
};

/** A fake narration of `cues` at 1000 samples a second: each word takes 0.3 s. */
function narrate(cues: readonly ScriptCue[]) {
  const spoken = cues.map((cue) => {
    const words = [...cue.text.matchAll(/\S+/g)].map((w, i) => ({ text: w[0], char: w.index, start: i * 0.3 }));
    return { samples: words.length * 300, words };
  });
  return chapterNarration(cues, spoken, 1000);
}

/** A one-chapter project with these rows, drawn on a fake narration. */
function draw(rows: () => Row[]) {
  const project = defineProject({
    title: "Sync",
    theme,
    chapters: [defineChapter({ heading: "Sync", metaphor: "a clock", rows })],
  });
  const read = readChapter(project, 1);
  if (read.value === undefined) throw new Error("the chapter did not read");
  const narration = narrate(narrationScript(project.title, [read.value])[1] ?? []);
  return { project, narration, run: renderChapter(project, 1, { narration }) };
}

/** The ends of the parts of a move with two plays on its say (20 words, 6 s on the fake
 * narration), the second of its start, and the draw. `row` makes the show of the move. */
function twoPlays(row: (move: (s: m.Scene) => void) => Row) {
  const ends: number[] = [];
  let start = 0;
  const move = (s: m.Scene) => {
    // The order pass runs the move first, with no clock: keep the times of the drawing.
    ends.length = 0;
    start = s.time;
    s.play(m.FadeIn(m.Square()));
    ends.push(s.time);
    s.play(m.GrowFromCenter(m.Circle().shift([2, 0])));
    ends.push(s.time);
  };
  const drawn = draw(() => [
    paragraph(),
    say`A square fades in on the left, and then a circle grows beside it on the right of the screen.`,
    row(move),
    say`They stay.`,
  ]);
  return { ...drawn, ends, start, say: 6 };
}

test("a move takes its share of its say, its parts split it, and the picture holds to the next say", () => {
  const { run, narration, ends, start, say: length } = twoPlays((move) => show`a square, then a circle``25%`(move));
  const they = narration.cues[1]?.words.find((w) => w.text === "They")?.startFrame ?? 0;
  expect(run.value?.waits.filter((w) => w.sample === they)).toEqual([]);
  expect(run.diagnostics).toEqual([]);
  // A quarter of 6 s is 1.5 s, in two equal parts.
  expect(Math.abs((ends[1] ?? 0) - start - length / 4)).toBeLessThan(0.1);
  expect(Math.abs((ends[0] ?? 0) - start - length / 8)).toBeLessThan(0.1);
});

test("a share of its say scales with the say, and seconds do not", () => {
  const shared = twoPlays((move) => show`a square, then a circle``50%`(move));
  expect(Math.abs((shared.ends[1] ?? 0) - shared.start - shared.say / 2)).toBeLessThan(0.1);
  const timed = twoPlays((move) => show`a square, then a circle``1.5s`(move));
  expect(Math.abs((timed.ends[1] ?? 0) - timed.start - 1.5)).toBeLessThan(0.1);
  expect(Math.abs((timed.ends[0] ?? 0) - timed.start - 0.75)).toBeLessThan(0.1);
});

/** The diagnostics of reading a chapter with `rows`. */
function readRows(rows: () => Row[]) {
  const project = defineProject({
    title: "Sync",
    theme,
    chapters: [defineChapter({ heading: "Sync", metaphor: "a clock", rows })],
  });
  return readChapter(project, 1).diagnostics;
}

test("a move with no timing, or a wrong one, stops at its row", () => {
  const fix = "write the share of its say after the note, as show`note``25%`, or seconds, as show`note``3s`";
  const line = new Error().stack?.match(/sync\.test\.ts:(\d+)/)?.[1];
  // @ts-expect-error -- `show`note`` with no timing is not a row.
  const none = readRows(() => [paragraph(), say`A square.`, show`a square`]);
  expect(none.map((d) => [d.message, d.hint, d.location?.line])).toEqual([
    ["show: the move has no timing", fix, Number(line) + 2],
  ]);
  // The form of #374, a function right after the note: a type error, and the same error.
  // @ts-expect-error -- a function is not a timing.
  const old = readRows(() => [paragraph(), say`A square.`, show`a square`(() => {})]);
  expect(old.map((d) => d.message)).toEqual(["show: the move has no timing"]);
  for (const [row, text] of [
    [() => show`a square``fast`, "fast"],
    [() => show`a square``25`, "25"],
    [() => show`a square``150%`, "150%"],
    [() => show`a square``0s`, "0s"],
    [() => show`a square`` 25%`, " 25%"],
  ] as const) {
    const wrong = readRows(() => [paragraph(), say`A square.`, row()]);
    expect(wrong.map((d) => [d.message, d.hint])).toEqual([[`show: \`${text}\` is not a timing`, fix]]);
  }
});

test("a move longer than its say makes the narration wait, with a warning at the move", () => {
  const { run, narration } = draw(() => [
    paragraph(),
    say`A slow build.`,
    show`the square builds slowly``6s`((s) => {
      s.play(m.Create(m.Square()));
      s.wait();
      s.play(m.FadeIn(m.Circle()));
    }),
    say`Then it stays.`,
  ]);
  const then = narration.cues[1]?.words.find((w) => w.text === "Then")?.startFrame ?? 0;
  expect(run.value?.waits.filter((w) => w.sample === then).length).toBe(1);
  expect(run.diagnostics.map((d) => d.message)).toEqual([
    expect.stringMatching(/^the narration waits \d\.\d s for this move$/),
  ]);
});

/** The findings of a draw of a fade of 0.3 s on a say of 6 s; `row` makes its show. */
const fade = (row: (move: (s: m.Scene) => void) => Row) =>
  draw(() => [
    paragraph(),
    say`A square fades in on the left, and then a circle grows beside it on the right of the screen.`,
    row((s) => s.play(m.FadeIn(m.Square(), { runTime: 0.3 }))),
    say`It stays.`,
  ]).run.diagnostics.map((d) => d.message);

test("a play much slower than its animations is a warning", () => {
  // A quarter of 6 s is 1.5 s, for a fade of 0.3 s.
  expect(fade((move) => show`a square``25%`(move))).toEqual([
    expect.stringMatching(/^this play runs 1\.5 s, \d\.\d times the 0\.3 s of its animations: it moves slowly$/),
  ]);
  // 10% is 0.6 s: no warning.
  expect(fade((move) => show`a square``10%`(move))).toEqual([]);
  // Two parts of 0.75 s for animations of 1 s: no warning.
  expect(twoPlays((move) => show`a square, then a circle``25%`(move)).run.diagnostics).toEqual([]);
});

/** The first finding of `check` on a chapter with `move` as its one move. */
function first(move: (s: m.Scene) => void): string | undefined {
  const project = defineProject({
    title: "Sync",
    theme,
    chapters: [
      defineChapter({
        heading: "Sync",
        metaphor: "a clock",
        rows: () => [paragraph(), say`A square.`, show`a square``25%`(move)],
      }),
    ],
  });
  return checkChapter(project, 1).diagnostics[0]?.message;
}

test("a play in a move has no runTime, and a wait in a move has no seconds", () => {
  expect(first((s) => s.play(m.FadeIn(m.Square()), { runTime: 2 }))).toBe(
    "s.play: a play in a move has no runTime: it is one part of the move",
  );
  expect(first((s) => s.wait(1))).toBe("s.wait: a wait in a move has no seconds: it is one part of the move");
  expect(first((s) => s.wait())).toBeUndefined();
});
