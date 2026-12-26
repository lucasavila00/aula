import { m } from "@beff/aula";

import { comeOut, goAround, magnifier, mark, page, panel, robot, sentence, words } from "./assets.ts";

/** The moves of the chapter "Words and pictures together", in order. The note of each `show` says what its move shows. */
export function wordsAndPicturesTogether(sentenceText: string) {
  const agent = robot(2.2).moveTo([-5.4, 0.5]);
  const dashes = words(6, 0.22).moveTo([0.8, 0.5]);
  const spoken = sentence(sentenceText, 44).moveTo([0.8, 0.5]);
  // Three pieces of the storyboard. The first one is large before the two others come.
  const places = [-4.5, 0, 4.5];
  const angles = [0.9, 2, 3.1];
  const first = panel(5, "sketch", angles[0]).moveTo([0, 0.85]);
  const others = [1, 2].map((i) => panel(3.9, "sketch", angles[i]).moveTo([places[i] ?? 0, 0.8]));
  const sketches = [first, ...others];
  const rowAt = (x: number) => words(3, 0.16).moveTo([x, -0.75]);
  const firstRow = rowAt(-4.5);
  const otherRows = [rowAt(0), rowAt(4.5)];
  const rows = [firstRow, ...otherRows];
  // The second robot and its page wait at the right of the frame.
  const reviewer = robot(2).moveTo([10.8, 0.5]);
  const source = page(2).moveTo([8.75, 0.4]);
  const glass = magnifier(0.9).moveTo([3.85, 0.2]);
  const tickX = [-5.05, -1.85, 1.35];
  const ticks = tickX.map((x) => mark(true, 0.55).moveTo([x + 1, 1.4]));

  return {
    writeWords: (s: m.Scene) => {
      s.play(m.FadeIn(agent), { runTime: 0.7 });
      s.play(comeOut(dashes, agent), { runTime: 1.1 });
    },
    readSentence: (s: m.Scene) => {
      s.play(m.FadeOut(dashes), { runTime: 0.5 });
      s.play(m.FadeIn(spoken), { runTime: 0.6 });
    },
    openFrame: (s: m.Scene) => {
      s.play(m.FadeOut(agent), { runTime: 0.5 });
      s.play(spoken.animate.scale(0.9).moveTo([0, -1.35]), m.FadeIn(first.frame, { shift: m.DOWN }), { runTime: 1 });
    },
    sketchNote: (s: m.Scene) => {
      s.play(
        m.LaggedStart(m.FadeIn(first.sun), m.FadeIn(first.earth), m.FadeIn(first.orbit), m.FadeIn(first.moon), {
          lagRatio: 0.5,
        }),
      );
    },
    addPieces: (s: m.Scene) => {
      s.play(m.FadeOut(spoken), { runTime: 0.5 });
      s.play(first.animate.scale(0.78).moveTo([-4.5, 0.8]), comeOut(firstRow, spoken), { runTime: 1.1 });
      s.play(...others.map((sketch) => comeOut(sketch, first)), ...otherRows.map((row) => comeOut(row, firstRow)), {
        runTime: 1.2,
      });
    },
    playWithNoWords: (s: m.Scene) => {
      s.play(...rows.map((row) => m.FadeOut(row)), { runTime: 0.6 });
      s.play(m.LaggedStart(...sketches.map((sketch, i) => goAround(sketch, angles[i] ?? 0, 1.1)), { lagRatio: 0.7 }));
    },
    bringReviewer: (s: m.Scene) => {
      s.play(...rows.map((row) => m.FadeIn(row)), { runTime: 0.6 });
      s.play(
        m
          .VGroup(...sketches, ...rows)
          .animate.scale(0.71)
          .moveTo([-2.2, 0.5]),
        { runTime: 0.9 },
      );
      s.play(m.VGroup(reviewer, source).animate.shift([-5, 0]), { runTime: 0.9 });
    },
    compareWords: (s: m.Scene) => {
      const over = (row: m.Mobject) => row.getCenter();
      s.play(comeOut(glass, reviewer), { runTime: 0.5 });
      s.play(m.Wait(0.5));
      s.play(glass.animate.moveTo(over(rows[2] ?? source)), { runTime: 0.7 });
      s.play(glass.animate.moveTo(over(firstRow)), { runTime: 1.1 });
    },
    passCheck: (s: m.Scene) => {
      s.play(m.FadeOut(glass), { runTime: 0.5 });
      s.play(m.LaggedStart(...ticks.map((tick) => m.GrowFromCenter(tick)), { lagRatio: 0.5 }), { runTime: 1.2 });
    },
  };
}
