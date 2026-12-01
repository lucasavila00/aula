// Run times as in Manim CE: each animation has its own, groups combine them, and `s.play`'s
// `runTime` replaces the run time of every animation.
import { expect, test } from "vitest";

import { defineChapter, defineProject, m, readChapter, renderChapter, say, show, paragraph } from "./index.ts";
import { estimateNarration, narrationScript } from "./text.ts";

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

/** The progress of each probe of `move` at each frame (15 a second), from the start of its play:
 * one line for each probe, `-` before it begins. A probe is a linear animation named `name`. */
function timings(move: (s: m.Scene, probe: (name: string, opts?: m.AnimationOptions) => m.Animation) => void) {
  const now = new Map<string, number>();
  const rows = new Map<string, string[]>();
  const probe = (name: string, opts: m.AnimationOptions = {}): m.Animation => {
    rows.set(name, []);
    return m.UpdateFromAlphaFunc(m.Dot(), (_, alpha) => now.set(name, alpha), { rateFunc: m.linear, ...opts });
  };
  const chapter = defineChapter({
    heading: "Clocks",
    metaphor: "a clock",
    rows: () => [
      paragraph(),
      say`One clock ticks for a long time, and the other clocks tick after it, one at a time, until all stop.`,
      show`the clocks tick`((s) => {
        // An updater runs once at each frame, after the animations.
        const clock = m.Dot().addUpdater(() => {
          for (const [name, row] of rows) row.push(now.has(name) ? (now.get(name) ?? 0).toFixed(2) : "  - ");
        });
        s.add(clock);
        move(s, probe);
        s.remove(clock);
      }),
    ],
  });
  const project = defineProject({ title: "Clocks", theme, chapters: [chapter] });
  const read = readChapter(project, 1);
  if (read.value === undefined) throw new Error("the chapter did not read");
  const narration = estimateNarration(narrationScript(project.title, [read.value])[1] ?? []);
  const drawn = renderChapter(project, 1, { narration });
  expect(drawn.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return [...rows].map(([name, row]) => `${name.padEnd(6)} ${row.join(" ")}`);
}

test("each animation plays for its own run time; the play ends with the longest", () => {
  expect(timings((s, probe) => s.play(probe("one"), probe("two", { runTime: 2 })))).toMatchInlineSnapshot(`
    [
      "one    0.07 0.13 0.20 0.27 0.33 0.40 0.47 0.53 0.60 0.67 0.73 0.80 0.87 0.93 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00",
      "two    0.03 0.07 0.10 0.13 0.17 0.20 0.23 0.27 0.30 0.33 0.37 0.40 0.43 0.47 0.50 0.53 0.57 0.60 0.63 0.67 0.70 0.73 0.77 0.80 0.83 0.87 0.90 0.93 0.97 1.00",
    ]
  `);
});

test("the run time of s.play replaces the run time of every animation", () => {
  expect(timings((s, probe) => s.play(probe("half", { runTime: 0.5 }), probe("play"), { runTime: 1.5 })))
    .toMatchInlineSnapshot(`
      [
        "half   0.05 0.09 0.14 0.18 0.23 0.27 0.32 0.36 0.41 0.45 0.50 0.55 0.59 0.64 0.68 0.73 0.77 0.82 0.86 0.91 0.95 1.00",
        "play   0.05 0.09 0.14 0.18 0.23 0.27 0.32 0.36 0.41 0.45 0.50 0.55 0.59 0.64 0.68 0.73 0.77 0.82 0.86 0.91 0.95 1.00",
      ]
    `);
});

test("AnimationGroup: each child for its run time, the group as long as the longest", () => {
  expect(timings((s, probe) => s.play(m.AnimationGroup(probe("a", { runTime: 0.5 }), probe("b", { runTime: 1.5 })))))
    .toMatchInlineSnapshot(`
      [
        "a      0.14 0.27 0.41 0.55 0.68 0.82 0.95 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00",
        "b      0.05 0.09 0.14 0.18 0.23 0.27 0.32 0.36 0.41 0.45 0.50 0.55 0.59 0.64 0.68 0.73 0.77 0.82 0.86 0.91 0.95 1.00",
      ]
    `);
});

test("LaggedStart: each child starts lagRatio of the run time of the one before it", () => {
  expect(
    timings((s, probe) => s.play(m.LaggedStart(probe("a", { runTime: 2 }), probe("b"), probe("c"), { lagRatio: 0.5 }))),
  ).toMatchInlineSnapshot(`
    [
      "a      0.03 0.07 0.10 0.13 0.16 0.20 0.23 0.26 0.30 0.33 0.36 0.39 0.43 0.46 0.49 0.53 0.56 0.59 0.63 0.66 0.69 0.72 0.76 0.79 0.82 0.86 0.89 0.92 0.95 0.99 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00",
      "b      0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.05 0.12 0.18 0.25 0.32 0.38 0.45 0.51 0.58 0.64 0.71 0.78 0.84 0.91 0.97 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00",
      "c      0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.01 0.08 0.14 0.21 0.28 0.34 0.41 0.47 0.54 0.61 0.67 0.74 0.80 0.87 0.93 1.00",
    ]
  `);
});

test("a run time on a group stretches the whole group", () => {
  expect(
    timings((s, probe) =>
      s.play(m.LaggedStart(probe("a"), probe("b"), { lagRatio: 1, runTime: 1 }), probe("whole", { runTime: 1 })),
    ),
  ).toMatchInlineSnapshot(`
    [
      "a      0.13 0.27 0.40 0.53 0.67 0.80 0.93 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00",
      "b      0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.07 0.20 0.33 0.47 0.60 0.73 0.87 1.00",
      "whole  0.07 0.13 0.20 0.27 0.33 0.40 0.47 0.53 0.60 0.67 0.73 0.80 0.87 0.93 1.00",
    ]
  `);
});

test("s.play's run time stretches a group", () => {
  expect(timings((s, probe) => s.play(m.AnimationGroup(probe("a"), probe("b", { runTime: 0.5 })), { runTime: 2 })))
    .toMatchInlineSnapshot(`
      [
        "a      0.03 0.07 0.10 0.13 0.17 0.20 0.23 0.27 0.30 0.33 0.37 0.40 0.43 0.47 0.50 0.53 0.57 0.60 0.63 0.67 0.70 0.73 0.77 0.80 0.83 0.87 0.90 0.93 0.97 1.00",
        "b      0.07 0.13 0.20 0.27 0.33 0.40 0.47 0.53 0.60 0.67 0.73 0.80 0.87 0.93 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00",
      ]
    `);
});

test("Succession: one after another, each for its run time, with a Wait between", () => {
  expect(
    timings((s, probe) => s.play(m.Succession(probe("a", { runTime: 0.5 }), m.Wait(1), probe("b", { runTime: 0.5 })))),
  ).toMatchInlineSnapshot(`
    [
      "a      0.13 0.27 0.40 0.53 0.67 0.80 0.93 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00 1.00",
      "b        -    -    -    -    -    -    -    -    -    -    -    -    -    -    -    -    -    -    -    -    -    -  0.07 0.20 0.33 0.47 0.60 0.73 0.87 1.00",
    ]
  `);
});
