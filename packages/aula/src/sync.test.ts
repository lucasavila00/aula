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

interface Key {
  t: number;
}
interface Layer {
  ip: number;
  ks: { s: { a: number; k: Key[] } };
}

/** The ends of the two parts of the move of `twoPlays`, in seconds, from its Lottie: the
 * circle appears when the first part ends, and its growth (scale keyframes) ends with the
 * second part. */
function partEnds(lottie: string): number[] {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- aula wrote this Lottie in this run
  const { layers } = JSON.parse(lottie) as { layers: Layer[] };
  const circle = layers.find((l) => l.ks.s.a === 1);
  if (circle === undefined) throw new Error("no layer grows");
  const last = circle.ks.s.k.at(-1)?.t ?? 0;
  return [circle.ip / 15, (last + 1) / 15];
}

/** The ends of the parts of a move with two plays on its say (20 words, 6 s on the fake
 * narration), the second of its start, and the draw. `row` makes the show of the move. */
function twoPlays(row: (move: (s: m.Scene) => void) => Row) {
  let start = 0;
  const move = (s: m.Scene) => {
    start = s.time;
    s.play(m.FadeIn(m.Square()));
    s.play(m.GrowFromCenter(m.Circle().shift([2, 0])));
  };
  const drawn = draw(() => [
    paragraph(),
    say`A square fades in on the left, and then a circle grows beside it on the right of the screen.`,
    row(move),
    say`They stay.`,
  ]);
  const ends = partEnds(drawn.run.value?.lottie ?? "{}");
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

/** A dot that runs on the real clock: its updater takes dt. */
const runner = () => m.Dot().addUpdater((d, dt) => d.shift([dt, 0]));

test("a move does not read an object on the real clock after its first part", () => {
  // Before the first part, the move reads it: the move starts now on both clocks.
  expect(
    first((s) => {
      const dot = runner();
      s.add(dot);
      dot.getCenter();
      s.play(m.FadeIn(m.Square()));
    }),
  ).toBeUndefined();
  const project = defineProject({
    title: "Sync",
    theme,
    chapters: [
      defineChapter({
        heading: "Sync",
        metaphor: "a clock",
        rows: () => {
          const dot = runner();
          return [
            paragraph(),
            say`A square.`,
            show`a square, and the dot runs``25%`((s) => {
              s.add(dot);
              s.play(m.FadeIn(m.Square()));
              dot.getCenter();
            }),
          ];
        },
      }),
    ],
  });
  const line = Number(new Error().stack?.match(/sync\.test\.ts:(\d+)/)?.[1]) - 7;
  const found = checkChapter(project, 1).diagnostics[0];
  expect([found?.message, found?.hint, found?.location?.line]).toEqual([
    "getCenter: this object runs on the real clock, so a move cannot read or change it after its first part",
    'read or change it before the first play of the move, or give its dt updater { clock: "move" }',
    line,
  ]);
  // On the clock of the move, it is not closed.
  expect(
    first((s) => {
      const dot = m.Dot().addUpdater((d, dt) => d.shift([dt, 0]), { clock: "move" });
      s.add(dot);
      s.play(m.FadeIn(m.Square()));
      dot.getCenter();
    }),
  ).toBeUndefined();
  // An animation of it in a move is an error of the engine.
  expect(
    first((s) => {
      const dot = runner();
      s.add(dot);
      s.play(m.FadeOut(dot));
    }),
  ).toBe("s.play: this changes an object on the real clock in a move");
});

test("a play in a move has no runTime, and a wait in a move has no seconds", () => {
  expect(first((s) => s.play(m.FadeIn(m.Square()), { runTime: 2 }))).toBe(
    "s.play: a play in a move has no runTime: it is one part of the move",
  );
  expect(first((s) => s.wait(1))).toBe("s.wait: a wait in a move has no seconds: it is one part of the move");
  expect(first((s) => s.wait())).toBeUndefined();
});
