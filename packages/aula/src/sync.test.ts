// A move fills its say (#374): its parts share the length of the say, a move can have its own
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

test("the parts of a move share its say, and the picture holds to the next say", () => {
  const ends: number[] = [];
  let start = 0;
  const { run, narration } = draw(() => [
    paragraph(),
    say`A square fades in, and then a circle grows beside it.`,
    show`a square, then a circle`((s) => {
      // The order pass runs the move first, with no clock: keep the times of the drawing.
      ends.length = 0;
      start = s.time;
      s.play(m.FadeIn(m.Square()));
      ends.push(s.time);
      s.play(m.GrowFromCenter(m.Circle().shift([2, 0])));
      ends.push(s.time);
    }),
    say`They stay.`,
  ]);
  // The move ends on the first word of the next say, and its two parts are equal. (The
  // narration can wait for the chapter card before the first say: not for the move.)
  const they = narration.cues[1]?.words.find((w) => w.text === "They")?.startFrame ?? 0;
  expect(run.value?.waits.filter((w) => w.sample === they)).toEqual([]);
  const next =
    (run.value?.narration.cues[1]?.words.find((w) => w.text === "They")?.startFrame ?? 0) / narration.sampleRate;
  expect(Math.abs((ends[1] ?? 0) - next)).toBeLessThan(0.1);
  expect(Math.abs((ends[0] ?? 0) - start - ((ends[1] ?? 0) - (ends[0] ?? 0)))).toBeLessThan(0.1);
});

test("a move longer than its say makes the narration wait, with a warning at the move", () => {
  const { run, narration } = draw(() => [
    paragraph(),
    say`A slow build.`,
    show`the square builds slowly`({ seconds: 6 }, (s) => {
      s.play(m.Create(m.Square()));
    }),
    say`Then it stays.`,
  ]);
  const then = narration.cues[1]?.words.find((w) => w.text === "Then")?.startFrame ?? 0;
  expect(run.value?.waits.filter((w) => w.sample === then).length).toBe(1);
  expect(run.diagnostics.map((d) => d.message)).toEqual([
    expect.stringMatching(/^the narration waits \d\.\d s for this move$/),
  ]);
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
        rows: () => [paragraph(), say`A square.`, show`a square`(move)],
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
