// Run times as in Manim CE, in a scene outside a chapter (the card): each animation has its
// own, groups combine them, and `s.play`'s `runTime` replaces the run time of every animation.
import { expect, test } from "vitest";

import { AulaThumbnail, AulaVideo, m, renderChapter, say, videoRun } from "../src/index.ts";
import { estimateNarration } from "aula-engine";
import { resolvedVideo } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

const theme: m.ThemePart = {
  picture: {
    background: "#000000",
    heading: "#FFFFFF",
    accent: "#FFFF00",
    docked: "#888888",
    headingSize: 52,
    kickerSize: 20,
    dockedSize: 24,
    numberSize: 16,
  },
};

/** The steps of a play between two reads of `timings`: a quarter of a second (the engine runs 240 steps a second). */
const QUARTER = 60;

/** The progress of each probe of `move` at each quarter of a second, from the start of its play:
 * one line for each probe, `-` before it begins. A probe is a linear animation named `name`. */
async function timings(
  move: (s: m.Scene, probe: (name: string, opts?: m.AnimationOptions | null | undefined) => m.Animation) => void,
) {
  const now = new Map<string, number>();
  const rows = new Map<string, string[]>();
  const probe = (name: string, opts: m.AnimationOptions | null | undefined): m.Animation => {
    rows.set(name, []);
    return m.UpdateFromAlphaFunc(m.Dot(), (_, alpha) => now.set(name, alpha), { rateFunc: m.linear, ...opts });
  };
  // The card is a scene outside a chapter: Manim's run times hold there.
  const card = (s: m.Scene): void => {
    let steps = 0;
    // An updater runs once at each step, after the animations.
    const clock = m.Dot().addUpdater(() => {
      steps += 1;
      if (steps % QUARTER !== 0) return;
      for (const [name, row] of rows) row.push(now.has(name) ? (now.get(name) ?? 0).toFixed(2) : "  - ");
    });
    s.add(clock);
    move(s, probe);
    s.remove(clock);
  };
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "clocks",
      music: false,
      title: say`Clocks`,
      theme: m.mergeTheme(theme, { picture: { card } }),
      chapters: [],
    }),
  );
  const narration = estimateNarration(tested, project, [], 0);
  const drawn = renderChapter(project, 0, { narration });
  expect(drawn.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return [...rows].map(([name, row]) => `${name.padEnd(6)} ${row.join(" ")}`);
}

test("each animation plays for its own run time; the play ends with the longest", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await timings((s, probe) => s.play(probe("one"), probe("two", { runTime: 2 })))).toMatchInlineSnapshot(`
    [
      "one    0.25 0.50 0.75 1.00 1.00 1.00 1.00 1.00",
      "two    0.13 0.25 0.38 0.50 0.63 0.75 0.88 1.00",
    ]
  `);
});

test("the run time of s.play replaces the run time of every animation", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await timings((s, probe) => s.play(probe("half", { runTime: 0.5 }), probe("play"), { runTime: 1.5 })))
    .toMatchInlineSnapshot(`
      [
        "half   0.17 0.33 0.50 0.67 0.83 1.00",
        "play   0.17 0.33 0.50 0.67 0.83 1.00",
      ]
    `);
});

test("AnimationGroup: each child for its run time, the group as long as the longest", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(
    await timings((s, probe) => s.play(m.AnimationGroup(probe("a", { runTime: 0.5 }), probe("b", { runTime: 1.5 })))),
  ).toMatchInlineSnapshot(`
    [
      "a      0.50 1.00 1.00 1.00 1.00 1.00",
      "b      0.17 0.33 0.50 0.67 0.83 1.00",
    ]
  `);
});

test("LaggedStart: each child starts lagRatio of the run time of the one before it", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(
    await timings((s, probe) =>
      s.play(m.LaggedStart(probe("a", { runTime: 2 }), probe("b"), probe("c"), { lagRatio: 0.5 })),
    ),
  ).toMatchInlineSnapshot(`
    [
      "a      0.13 0.25 0.38 0.50 0.63 0.75 0.88 1.00 1.00 1.00",
      "b      0.00 0.00 0.00 0.00 0.25 0.50 0.75 1.00 1.00 1.00",
      "c      0.00 0.00 0.00 0.00 0.00 0.00 0.25 0.50 0.75 1.00",
    ]
  `);
});

test("a run time on a group stretches the whole group", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(
    await timings((s, probe) =>
      s.play(m.LaggedStart(probe("a"), probe("b"), { lagRatio: 1, runTime: 1 }), probe("whole", { runTime: 1 })),
    ),
  ).toMatchInlineSnapshot(`
    [
      "a      0.50 1.00 1.00 1.00",
      "b      0.00 0.00 0.50 1.00",
      "whole  0.25 0.50 0.75 1.00",
    ]
  `);
});

test("s.play's run time stretches a group", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(
    await timings((s, probe) => s.play(m.AnimationGroup(probe("a"), probe("b", { runTime: 0.5 })), { runTime: 2 })),
  ).toMatchInlineSnapshot(`
    [
      "a      0.13 0.25 0.38 0.50 0.63 0.75 0.88 1.00",
      "b      0.25 0.50 0.75 1.00 1.00 1.00 1.00 1.00",
    ]
  `);
});

test("Succession: one after another, each for its run time, with a Wait between", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(
    await timings((s, probe) =>
      s.play(m.Succession(probe("a", { runTime: 0.5 }), m.Wait(1), probe("b", { runTime: 0.5 }))),
    ),
  ).toMatchInlineSnapshot(`
    [
      "a      0.50 1.00 1.00 1.00 1.00 1.00 1.00 1.00",
      "b        -    -    -    -    -  0.00 0.50 1.00",
    ]
  `);
});
