// Manim CE's rate functions as functions, the ease functions, Unwrite and
// TransformMatchingShapes (issue #149).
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

/** Plays `move` at 15 frames a second. `look` runs once at each frame, after the animations; the
 * result is its value at each frame, and the error diagnostics of the render. */
function frames(move: (s: m.Scene) => void, look: () => string) {
  const seen: string[] = [];
  const chapter = defineChapter({
    heading: "Frames",
    metaphor: "a film",
    rows: () => [
      paragraph(),
      say`The film runs frame by frame, and each frame is a little different from the frame before it.`,
      show`the frames`((s) => {
        const camera = m.Dot().addUpdater(() => {
          seen.push(look());
        });
        s.add(camera);
        move(s);
        s.remove(camera);
      }),
    ],
  });
  const project = defineProject({ title: "Frames", theme, chapters: [chapter] });
  const read = readChapter(project, 1);
  if (read.value === undefined) throw new Error("the chapter did not read");
  const narration = estimateNarration(narrationScript(project.title, [read.value])[1] ?? []);
  const drawn = renderChapter(project, 1, { narration });
  const errors = drawn.diagnostics.filter((d) => d.severity === "error").map((d) => d.message);
  return { seen, errors };
}

const at = (f: m.RateFunc) => [0, 0.25, 0.5, 0.75, 1].map((t) => f(t).toFixed(3)).join(" ");

test("the built-in rate functions are functions, with Manim's values", () => {
  const all = {
    linear: m.linear,
    smooth: m.smooth,
    thereAndBack: m.thereAndBack,
    thereAndBackWithPause: m.thereAndBackWithPause,
    easeInSine: m.easeInSine,
    easeOutSine: m.easeOutSine,
    easeInOutSine: m.easeInOutSine,
    easeInQuad: m.easeInQuad,
    easeOutQuad: m.easeOutQuad,
    easeInOutQuad: m.easeInOutQuad,
    easeInCubic: m.easeInCubic,
    easeOutCubic: m.easeOutCubic,
    easeInOutCubic: m.easeInOutCubic,
    easeInQuart: m.easeInQuart,
    easeOutQuart: m.easeOutQuart,
    easeInOutQuart: m.easeInOutQuart,
    easeInQuint: m.easeInQuint,
    easeOutQuint: m.easeOutQuint,
    easeInOutQuint: m.easeInOutQuint,
    easeInExpo: m.easeInExpo,
    easeOutExpo: m.easeOutExpo,
    easeInOutExpo: m.easeInOutExpo,
    easeInCirc: m.easeInCirc,
    easeOutCirc: m.easeOutCirc,
    easeInOutCirc: m.easeInOutCirc,
    easeInBack: m.easeInBack,
    easeOutBack: m.easeOutBack,
    easeInOutBack: m.easeInOutBack,
    easeInElastic: m.easeInElastic,
    easeOutElastic: m.easeOutElastic,
    easeInOutElastic: m.easeInOutElastic,
    easeInBounce: m.easeInBounce,
    easeOutBounce: m.easeOutBounce,
    easeInOutBounce: m.easeInOutBounce,
  };
  expect(Object.entries(all).map(([name, f]) => `${name.padEnd(22)} ${at(f)}`)).toMatchInlineSnapshot(`
    [
      "linear                 0.000 0.250 0.500 0.750 1.000",
      "smooth                 0.000 0.070 0.500 0.930 1.000",
      "thereAndBack           0.000 0.500 1.000 0.500 0.000",
      "thereAndBackWithPause  0.000 0.930 1.000 0.930 0.000",
      "easeInSine             0.000 0.076 0.293 0.617 1.000",
      "easeOutSine            0.000 0.383 0.707 0.924 1.000",
      "easeInOutSine          0.000 0.146 0.500 0.854 1.000",
      "easeInQuad             0.000 0.063 0.250 0.563 1.000",
      "easeOutQuad            0.000 0.438 0.750 0.938 1.000",
      "easeInOutQuad          0.000 0.125 0.500 0.875 1.000",
      "easeInCubic            0.000 0.016 0.125 0.422 1.000",
      "easeOutCubic           0.000 0.578 0.875 0.984 1.000",
      "easeInOutCubic         0.000 0.063 0.500 0.938 1.000",
      "easeInQuart            0.000 0.004 0.063 0.316 1.000",
      "easeOutQuart           0.000 0.684 0.938 0.996 1.000",
      "easeInOutQuart         0.000 0.031 0.500 0.969 1.000",
      "easeInQuint            0.000 0.001 0.031 0.237 1.000",
      "easeOutQuint           0.000 0.763 0.969 0.999 1.000",
      "easeInOutQuint         0.000 0.016 0.500 0.984 1.000",
      "easeInExpo             0.000 0.006 0.031 0.177 1.000",
      "easeOutExpo            0.000 0.823 0.969 0.994 1.000",
      "easeInOutExpo          0.000 0.016 0.500 0.984 1.000",
      "easeInCirc             0.000 0.032 0.134 0.339 1.000",
      "easeOutCirc            0.000 0.661 0.866 0.968 1.000",
      "easeInOutCirc          0.000 0.067 0.500 0.933 1.000",
      "easeInBack             0.000 -0.064 -0.088 0.183 1.000",
      "easeOutBack            0.000 0.817 1.088 1.064 1.000",
      "easeInOutBack          0.000 -0.100 0.500 1.100 1.000",
      "easeInElastic          0.000 -0.006 -0.016 0.088 1.000",
      "easeOutElastic         0.000 0.912 1.016 1.006 1.000",
      "easeInOutElastic       0.000 0.012 0.500 0.988 1.000",
      "easeInBounce           0.000 0.027 0.234 0.527 1.000",
      "easeOutBounce          0.000 0.473 0.766 0.973 1.000",
      "easeInOutBounce        0.000 0.117 0.500 0.883 1.000",
    ]
  `);
  // Manim's `unit_interval` and `zero`: outside 0..1, the end value, or 0 for there-and-back.
  expect([m.linear(-1), m.linear(2), m.easeOutBack(2), m.thereAndBack(2)]).toMatchInlineSnapshot(`
    [
      0,
      1,
      1,
      0,
    ]
  `);
});

test("rateFunc takes any function: a built-in one, or (t) => number", () => {
  const dot = m.Dot([0, 0]);
  const { seen, errors } = frames(
    (s) => {
      s.play(dot.animate({ rateFunc: (t) => t * t }).shift([4, 0]));
      s.play(dot.animate({ rateFunc: m.easeInOutSine }).shift([-4, 0]));
      s.play(m.Indicate(dot).setRateFunc((t) => m.thereAndBack(t) / 2));
    },
    () => dot.getX().toFixed(2),
  );
  expect(errors).toEqual([]);
  expect(seen.join(" ")).toMatchInlineSnapshot(
    `"0.02 0.07 0.16 0.28 0.44 0.64 0.87 1.14 1.44 1.78 2.15 2.56 3.00 3.48 4.00 3.96 3.83 3.62 3.34 3.00 2.62 2.21 1.79 1.38 1.00 0.66 0.38 0.17 0.04 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00 0.00"`,
  );
});

test("a rate function that throws or returns no number fails the render with its own error", () => {
  const throws = frames(
    (s) => {
      s.play(
        m.FadeIn(m.Dot(), {
          rateFunc: () => {
            throw new Error("no rate");
          },
        }),
      );
    },
    () => "",
  );
  expect(throws.errors).toMatchInlineSnapshot(`
    [
      "no rate",
    ]
  `);
  const nan = frames(
    (s) => {
      s.play(m.FadeIn(m.Dot(), { rateFunc: () => Number.NaN }));
    },
    () => "",
  );
  expect(nan.errors).toMatchInlineSnapshot(`
    [
      "rateFunc: returned NaN for t = 0.06666666666666667",
    ]
  `);
});

/** Which parts of `t` are drawn: one digit for each, the share of its points (0 to 9). */
const drawn = (t: m.Mobject, full: readonly number[]) =>
  t.submobjects.map((g, i) => Math.round((9 * g.getPoints().length) / (full[i] ?? 1))).join("");

test("Unwrite: Write backwards, the last part first; reverse: false starts at the first part", () => {
  const runs = [true, false].map((reverse) => {
    const text = m.Text("abcde");
    const full = text.submobjects.map((g) => g.getPoints().length);
    const { seen, errors } = frames(
      (s) => {
        s.add(text);
        s.play(m.Unwrite(text, { reverse }));
      },
      () => drawn(text, full),
    );
    // The last frame is after the end: the text is off the stage, and its parts have their
    // points again, for the next time it shows.
    return `reverse ${String(reverse)}: ${seen.slice(0, -1).join(" ")}, then ${drawn(text, full)}; errors ${String(errors.length)}`;
  });
  expect(runs).toMatchInlineSnapshot(`
    [
      "reverse true: 99999 99999 99999 99999 99997 99995 99973 99851 99620 97400 95200 73000 41000 20000, then 99999; errors 0",
      "reverse false: 99999 99999 99999 99999 79999 59999 37999 15899 02699 00479 00259 00037 00015 00003, then 99999; errors 0",
    ]
  `);
});

test("TransformMatchingShapes: parts with the same shape morph, at any place and size; the others fade", () => {
  const source = m.VGroup(m.Square({ sideLength: 1 }), m.Rectangle({ width: 2, height: 1 }), m.Circle()).arrange();
  const target = m
    .VGroup(m.Rectangle({ width: 4, height: 2 }), m.Triangle(), m.Square({ sideLength: 3 }))
    .arrange(m.DOWN);
  const [square, rectangle, circle] = source.submobjects;
  m.settle(m.TransformMatchingShapes(source, target));
  expect(
    [square, rectangle, circle].map((p) =>
      p === undefined
        ? ""
        : `${p.width.toFixed(2)} x ${p.height.toFixed(2)}, opacity ${p.getStrokeOpacity().toFixed(2)}`,
    ),
  ).toMatchInlineSnapshot(`
    [
      "3.00 x 3.00, opacity 1.00",
      "4.00 x 2.00, opacity 1.00",
      "2.00 x 2.00, opacity 0.00",
    ]
  `);
});
