import { AulaChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "../../../examples/example-kit/index.ts";

import { VALUE, code, picture } from "./parts.ts";

const { GREY, INK, label } = kit.aula;

const ANIM = "../../crates/aula-mobject/src/anim.rs";
const RATE = "../../crates/aula-mobject/src/rate.rs";

/** The Animation trait of crates/aula-mobject/src/anim.rs, without its other methods and comments, and
 * with the `&mut self` and `stage: &mut Stage` parameters of each call cut to an ellipsis. */
const TRAIT = [
  "pub trait Animation {",
  "    fn begin(…);",
  "    fn interpolate(…, alpha: f64, …);",
  "    fn finish(…);",
  "}",
].join("\n");

const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x));

/** Manim's smooth (crates/aula-mobject/src/rate.rs), to draw its curve. */
function smooth(t: number): number {
  const error = sigmoid(-5);
  return Math.min(1, Math.max(0, (sigmoid(10 * (t - 0.5)) - error) / (1 - 2 * error)));
}

/** The progress bar: an outline from `x0`, `width` wide, at height `y`, with 0 and 1 under its ends. */
function progressBar(x0: number, width: number, y: number): { group: m.Mobject; outline: m.Mobject } {
  const outline = m
    .Rectangle({ width, height: 0.32 })
    .setStroke(VALUE, { width: 2.5 })
    .moveTo([x0 + width / 2, y]);
  const zero = label("0", INK).nextTo(outline, m.DOWN, { buff: 0.15 }).alignTo(outline, m.LEFT);
  const one = label("1", INK).nextTo(outline, m.DOWN, { buff: 0.15 }).alignTo(outline, m.RIGHT);
  return { group: m.VGroup(outline, zero, one), outline };
}

/** A solid amber fill of the bar `outline`, from its left edge to `fraction` of its width. */
function fill(outline: m.Mobject, from: number, to: number): m.Mobject {
  const w = outline.width;
  return m
    .Rectangle({ width: w * (to - from), height: outline.height })
    .setStroke(VALUE, { width: 0 })
    .setFill(VALUE, { opacity: 0.75 })
    .moveTo([outline.left() + (w * (from + to)) / 2, outline.getCenter()[1]]);
}

export default AulaChapter({
  id: "from-start-to-target",
  heading: say`From start to target`,
  metaphor:
    "a morph: a faint start copy and a solid target copy of the teal box, with an amber progress bar under them that fills from zero to one.",
  camera: "breathe",
  timeline: () => {
    // Paragraph 1: the trait and the bar that fills in frame steps.
    const panel = code(TRAIT);
    panel.moveTo([-3.2, 0.4]).alignTo([-6.8, 0.4], m.LEFT);
    const STEPS = 10;
    const bar = progressBar(3.1, 3.1, 0.4);
    const steps = Array.from({ length: STEPS }, (_, i) => fill(bar.outline, i / STEPS, (i + 1) / STEPS));
    const finishTick = m
      .Line([bar.outline.right(), bar.outline.bottom()], [bar.outline.right(), 0.95])
      .setStroke(INK, { width: 4 });
    const finishName = label("finish", GREY).nextTo(finishTick, m.UP, { buff: 0.1 }).alignTo(finishTick, m.RIGHT);
    const beginTick = m
      .Line([bar.outline.left(), bar.outline.bottom()], [bar.outline.left(), 0.95])
      .setStroke(INK, { width: 4 });
    const beginName = label("begin", GREY).nextTo(beginTick, m.UP, { buff: 0.1 }).alignTo(beginTick, m.LEFT);
    const frameName = label("frames", GREY).nextTo(bar.outline, m.DOWN, { buff: 0.15 });

    // Paragraph 2: the start and target copies and their points.
    const start = picture([-4.3, 0.8]);
    start.group.setOpacity(0.25);
    // The ghost copy's word would be illegible at this opacity: the box alone is the copy.
    start.text.setOpacity(0);
    const target = picture([4.3, 0.8]);
    const startName = label("start", GREY).nextTo(start.box, m.UP, { buff: 0.15 });
    const targetName = label("target", GREY).nextTo(target.box, m.UP, { buff: 0.15 });
    const POINTS = 8;
    const dotsOf = (box: m.Mobject): m.Mobject[] =>
      Array.from({ length: POINTS }, (_, i) =>
        m.Dot(box.pointFromProportion(i / POINTS), { radius: 0.06 }).setColor(INK),
      );
    const startDots = dotsOf(start.box);
    const targetDots = dotsOf(target.box);
    const pairs = startDots.map((d, i) =>
      // Each pair bows by its own arc, so pairs on one edge do not overlap.
      m
        .Line(d.getCenter(), (targetDots[i] ?? d).getCenter(), { pathArc: (i - 3.5) * 0.1 })
        .setStroke(GREY, { width: 1.5, opacity: 0.7 }),
    );
    let full: m.Mobject;

    // Paragraph 3: the rate graph and the dot on it.
    const G = 2.6;
    const g0: m.Point = [-G / 2, -0.9];
    const at = (t: number, y: number): m.Point => [g0[0] + t * G, g0[1] + y * G];
    const xAxis = m.Line(at(0, 0), at(1.08, 0)).setStroke(GREY, { width: 2 });
    const yAxis = m.Line(at(0, 0), at(0, 1.08)).setStroke(GREY, { width: 2 });
    const xName = label("linear progress", GREY).nextTo(xAxis, m.DOWN, { buff: 0.15 });
    const diagonal = m.Line(at(0, 0), at(1, 1)).setStroke(GREY, { width: 3 });
    const samples = Array.from({ length: 41 }, (_, i) => at(i / 40, smooth(i / 40)));
    const curve = m.VMobject().setPointsSmoothly(samples).setStroke(VALUE, { width: 5 });
    const runner = m.Dot(at(0, 0), { radius: 0.1 }).setColor(VALUE);

    return [
      paragraph`an animation is three calls: begin, then interpolate on each frame, then finish.`({ sources: [ANIM] }),
      say`An animation in the engine answers three calls.`,
      show`a code panel with the three calls of the Animation trait appears at the left: begin, interpolate and finish``25%`(
        (s) => {
          s.play(m.FadeIn(panel, { shift: m.mul(m.RIGHT, 0.3) }));
        },
      ),
      say`Begin does the setup. Interpolate runs once for each frame with the progress from zero to one. Finish sets the end state.`,
      show`at the right, an amber progress bar appears with a first tick that marks begin, fills from zero to one in steps, one step for each frame, and a final tick marks finish``35%`(
        (s) => {
          s.play(m.FadeIn(bar.group), m.FadeIn(frameName));
          s.play(m.Create(beginTick), m.FadeIn(beginName));
          s.wait();
          // One play: a Succession introduces each step at its turn.
          s.play(m.Succession(...steps.map((x) => m.FadeIn(x, { rateFunc: m.linear }))));
          s.play(m.Create(finishTick), m.FadeIn(finishName));
        },
      ),

      paragraph`most animations are a morph: each node moves from a start state to a target state.`({
        sources: [ANIM],
      }),
      say`Most animations are one kind, a morph.`,
      show`the code panel leaves; a faint copy of the teal box appears at the left as the start, and a solid copy at the right as the target``25%`(
        (s) => {
          s.play(
            ...[panel, beginTick, beginName, finishTick, finishName, frameName].map((x) => m.FadeOut(x)),
            bar.group.animate.shift([-4.65, -1.7]),
            m.VGroup(...steps).animate.shift([-4.65, -1.7]),
          );
          s.play(m.LaggedStart(...steps.toReversed().map((x) => m.FadeOut(x)), { lagRatio: 0.5 }), {
            rateFunc: m.linear,
          });
          s.play(m.FadeIn(start.group), m.FadeIn(startName), m.FadeIn(target.group), m.FadeIn(targetName));
        },
      ),
      say`On begin, the morph builds a start state and a target state for every node. It gives both the same number of points.`,
      show`each copy gets the same row of small point dots along its outline, and grey lines pair each start dot with its target dot``45%`(
        (s) => {
          s.wait();
          s.play(
            m.LaggedStart(...startDots.map((d) => m.FadeIn(d)), { lagRatio: 0.2 }),
            m.LaggedStart(...targetDots.map((d) => m.FadeIn(d)), { lagRatio: 0.2 }),
          );
          s.play(m.LaggedStart(...pairs.map((p) => m.Create(p)), { lagRatio: 0.15 }));
        },
      ),

      paragraph`a fade in is a morph from a transparent copy to the node as it is.`({ sources: [ANIM] }),
      say`A fade in starts from a transparent copy and ends on the node unchanged.`,
      show`the pairing lines, the dots and the faint start copy leave; the target box empties to transparent, then the progress bar fills, and the box turns from transparent to solid at the target's place as the bar fills``55%`(
        (s) => {
          s.play(...[...pairs, ...startDots, ...targetDots, start.group, startName].map((x) => m.FadeOut(x)));
          // The target empties to its transparent start state, then fades in as the bar fills.
          s.play(m.FadeOut(target.group));
          full = fill(bar.outline, 0, 1);
          // The fill grows in width only, at the full height of the bar, from its left edge.
          const width = full.width;
          full.stretchToFitWidth(width * 0.001, { aboutEdge: m.LEFT });
          s.add(full);
          s.play(
            m.UpdateFromAlphaFunc(
              full,
              (f, a) => f.stretchToFitWidth(width * Math.max(a, 0.001), { aboutEdge: m.LEFT }),
              {
                rateFunc: m.linear,
              },
            ),
            m.FadeIn(target.group),
            { rateFunc: m.linear },
          );
        },
      ),

      paragraph`a rate function bends the linear progress, so the motion starts and ends slowly.`({
        sources: [RATE, ANIM],
      }),
      say`The progress is linear. Each animation bends it with its own rate function.`,
      show`the progress bar slides up and thins into the x axis of a small graph, linear progress; a straight grey diagonal, and the amber S curve of smooth over it, grow from it``100%`(
        (s) => {
          s.play(
            ...[targetName, ...bar.group.submobjects.slice(1)].map((x) => m.FadeOut(x)),
            m.ReplacementTransform(m.VGroup(bar.outline, full), xAxis),
          );
          s.play(target.group.animate.moveTo([-4.6, -1.55]));
          s.play(m.Create(yAxis), m.FadeIn(xName));
          s.play(m.Create(diagonal));
          s.play(m.Create(curve), m.FadeIn(label("smooth", VALUE).moveTo(at(1.3, 0.78))));
        },
      ),
      say`The default, smooth, starts slow and ends slow, so the box eases in and out.`,
      show`a dot runs along the S curve while the box moves from left to right, slow at both ends``60%`((s) => {
        s.play(m.FadeIn(runner));
        s.play(
          m.UpdateFromAlphaFunc(runner, (d, a) => d.moveTo(at(a, smooth(a))), { rateFunc: m.linear }),
          target.group.animate({ rateFunc: m.smooth }).moveTo([4.6, -1.55]),
        );
      }),
    ];
  },
});
