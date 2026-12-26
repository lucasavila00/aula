import { AulaChapter, m, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { enter } from "example-kit/chapter-video";
import { code, comeOut, GREY, INK, moon } from "example-kit/request-video";

import { asTimeGoes, curve, outline } from "./assets.ts";

const ANIM = "../../crates/aula-mobject/src/anim.rs";
const DECLARE = "../../crates/aula-mobject/src/declare.rs";
const RATE = "../../crates/aula-mobject/src/rate.rs";

export default AulaChapter({
  id: "only-the-start-and-the-end",
  heading: say`Only the start and the end`,
  metaphor: "the outline of the Moon between two forms: a full circle at the left, and a crescent at the right.",
  camera: "breathe",
  timeline: () => {
    const height = 2.5;
    const [left, right, y] = [-5.4, 5.4, 0.6];
    const start = outline(height, 1).shift([left, y]);
    const end = outline(height, 0).shift([right, y]);
    const first = moon(height).moveTo([left, y]);
    const order = code(0.8).moveTo([0, 2.4]);
    const between = [0.75, 0.5, 0.25].map((round) =>
      outline(height, round)
        .line.setStroke(GREY, { width: 4 })
        .setFill(GREY, { opacity: 0 })
        .shift([right + (left - right) * round, y]),
    );
    const ways = start.points.map((point, i) =>
      m
        .Line(point.getCenter(), end.points[i]?.getCenter() ?? m.ORIGIN)
        .setStroke(GREY, { width: 2.5 })
        .setZIndex(-1),
    );
    const moving = m.VGroup(
      start.line.copy().setFill(INK, { opacity: 0 }),
      ...start.points.map((point) => point.copy()),
    );
    const target = m.VGroup(end.line.copy().setFill(INK, { opacity: 0 }), ...end.points.map((point) => point.copy()));
    // The two outlines again, smaller and over the curve.
    const [small, high] = [0.5, 2.25];
    const top = [start, end].map((one, i) => {
      const line = one.line.copy();
      const middle = i === 0 ? left : right;
      return line.scale(small, { aboutPoint: [middle, y] }).shift([0, high - y]);
    });
    const speed = curve(4.4).moveTo([0, -0.2]);
    const dot = m.Dot(speed.line.getStart(), { radius: 0.13, color: INK });
    const bright = (line: m.Mobject) => line.animate.setStroke(INK, { width: 9 });

    return [
      paragraph`the code gives the two ends of a movement, and the engine makes each picture between them.`({
        sources: [ANIM],
      }),
      say`Now the code asks the engine to turn a full Moon into a crescent.`,
      show`the Moon fades in at the left, large, and becomes a round outline; a code tile comes in from above and goes into it, and a crescent outline comes out of the circle to the right``90%`(
        (s) => {
          start.line.setStroke(GREY);
          end.line.setStroke(GREY);
          s.play(m.FadeIn(first), { runTime: 0.7 });
          s.play(m.Create(start.line), m.FadeOut(first), m.FadeIn(order, { shift: [0, -0.5] }), { runTime: 0.8 });
          s.play(enter(order, [left + 0.75, y + 0.4], [left, y]));
          s.play(comeOut(end.line, start.line), { runTime: 0.9 });
        },
      ),
      say`A movement like this has only a start and an end.`,
      show`the round outline becomes white and thick, and then the crescent; the space between them stays empty``80%`(
        (s) => {
          s.play(bright(start.line), { runTime: 0.8 });
          s.play(bright(end.line), { runTime: 0.8 });
        },
      ),
      say`The engine makes every picture between them.`,
      show`three grey outlines come up between the two, one after the other, each one nearer to the crescent``80%`(
        (s) => {
          s.play(
            m.LaggedStart(...between.map((one, i) => comeOut(one, between[i - 1] ?? start.line)), { lagRatio: 0.6 }),
          );
        },
      ),

      paragraph`each point of the start has its place in the end, so the outline can change.`({
        sources: [ANIM, DECLARE],
      }),
      say`First, it puts the same number of points on both outlines.`,
      show`the grey outlines fade out; twelve amber points come up on the circle, and twelve on the crescent, in the same order``90%`(
        (s) => {
          s.play(m.FadeOut(...between), { runTime: 0.5 });
          s.play(
            m.LaggedStart(
              ...start.points.map((point, i) =>
                m.AnimationGroup(m.FadeIn(point, { scale: 0.2 }), m.FadeIn(end.points[i] ?? point, { scale: 0.2 })),
              ),
              { lagRatio: 0.25 },
            ),
            { runTime: 1.8 },
          );
        },
      ),
      say`Each point at the start now has its own point at the end.`,
      show`a thin grey line goes from each point of the circle to its point of the crescent``90%`((s) => {
        s.play(m.LaggedStart(...ways.map((way) => m.Create(way)), { lagRatio: 0.15 }));
      }),
      say`The points travel along these lines, and the outline goes with them.`,
      show`a copy of the circle with its points leaves the circle and goes to the crescent; each point stays on its line, and the outline changes with the points``100%`(
        (s) => {
          s.play(m.Transform(moving, target), { runTime: 2.6 });
        },
      ),

      paragraph`a curve says how far a movement is at each moment.`({ sources: [RATE, ANIM] }),
      say`A curve says how far the movement is at each moment.`,
      show`the lines and the points fade out; the two outlines become smaller and go up, and the curve grows below them from left to right``80%`(
        (s) => {
          s.play(m.FadeOut(...ways, ...start.points, ...end.points, moving), { runTime: 0.5 });
          s.play(m.Transform(start.line, top[0]), m.Transform(end.line, top[1]), { runTime: 0.8 });
          s.play(m.Create(speed.axes), { runTime: 0.6 });
          s.play(m.Create(speed.line, { rateFunc: asTimeGoes }), { runTime: 1 });
        },
      ),
      say`The usual curve starts slowly and ends slowly.`,
      show`a white dot goes along the curve, to the right at a steady speed, and above it an outline goes from the circle to the crescent: slow, fast, and slow again``100%`(
        (s) => {
          const travels = start.line.copy().setFill(INK, { opacity: 0 });
          s.play(m.FadeIn(dot), { runTime: 0.3 });
          s.play(
            m.MoveAlongPath(dot, speed.line, { rateFunc: asTimeGoes }),
            m.Transform(travels, end.line.copy().setFill(INK, { opacity: 0 })),
            {
              runTime: 3,
            },
          );
        },
      ),
    ];
  },
});
