// Manim CE's rate functions as functions, the ease functions, Unwrite and
// TransformMatchingShapes (issue #149).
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

/** Plays `move` in a scene outside a chapter (the card), where Manim's run times hold. `look` runs once at each step
 * of the engine (240 a second), after the animations; the result is its value at each step, and the error diagnostics
 * of the render. */
async function played(move: (s: m.Scene) => void, look: () => string) {
  const seen: string[] = [];
  // The look after the move, in the run: the engine frees the objects of a run when it ends.
  let after = "";
  const card = (s: m.Scene): void => {
    const camera = m.Dot().addUpdater(() => {
      seen.push(look());
    });
    s.add(camera);
    move(s);
    s.remove(camera);
    after = look();
  };
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "frames",
      music: false,
      title: say`Frames`,
      theme: m.mergeTheme(theme, { picture: { card } }),
      chapters: [],
    }),
  );
  const narration = estimateNarration(tested, project, [], 0);
  const drawn = renderChapter(project, 0, { narration });
  const errors = drawn.diagnostics.filter((d) => d.severity === "error").map((d) => d.message);
  return { seen, after, errors };
}

/** The values of `seen` at each `count`-th step. */
const each = (count: number, seen: readonly string[]) => seen.filter((_, i) => i % count === count - 1).join(" ");

const at = (f: m.RateFunc) => [0, 0.25, 0.5, 0.75, 1].map((t) => f(t).toFixed(3)).join(" ");

test("the built-in rate functions are functions, with Manim's values", async () => {
  await using _run = await videoRun(await pageEngine());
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

test("rateFunc takes any function: a built-in one, or (t) => number", async () => {
  await using _run = await videoRun(await pageEngine());
  const dot = m.Dot([0, 0]);
  const { seen, errors } = await played(
    (s) => {
      s.play(dot.animate({ rateFunc: (t) => t * t }).shift([4, 0]));
      s.play(dot.animate({ rateFunc: m.easeInOutSine }).shift([-4, 0]));
      s.play(m.Indicate(dot).setRateFunc((t) => m.thereAndBack(t) / 2));
    },
    () => dot.getX().toFixed(2),
  );
  expect(errors).toEqual([]);
  // Each quarter of a second of the three plays of one second.
  expect(each(60, seen)).toMatchInlineSnapshot(`"0.25 1.00 2.25 4.00 3.41 2.00 0.59 0.00 0.00 0.00 0.00 0.00"`);
});

test("a rate function that throws or returns no number fails the render with its own error", async () => {
  await using _run = await videoRun(await pageEngine());
  const throws = await played(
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
  const nan = await played(
    (s) => {
      s.play(m.FadeIn(m.Dot(), { rateFunc: () => Number.NaN }));
    },
    () => "",
  );
  expect(nan.errors).toMatchInlineSnapshot(`
    [
      "rateFunc: returned NaN for t = 0",
    ]
  `);
});

/** Which parts of `t` are drawn: one digit for each, the share of its points (0 to 9). */
const drawn = (t: m.Mobject, full: readonly number[]) =>
  t.submobjects.map((g, i) => Math.round((9 * g.getPoints().length) / (full[i] ?? 1))).join("");

test("Unwrite: Write backwards, the last part first; reverse: false starts at the first part and stays", async () => {
  await using _run = await videoRun(await pageEngine());
  const runs = [true, false].map(async (reverse) => {
    let onStage = false;
    // The text is made in the run of the chapter, at the first look.
    let made: { text: m.Mobject; full: number[] } | undefined | null;
    const text = () => {
      if (made == null) {
        const t = m.Text("abcde");
        made = { text: t, full: t.submobjects.map((g) => g.getPoints().length) };
      }
      return made;
    };
    const { seen, after, errors } = await played(
      (s) => {
        s.add(text().text);
        s.play(m.Unwrite(text().text, { reverse }));
        onStage = s.getMobjectFamilyMembers().includes(text().text);
      },
      () => drawn(text().text, text().full),
    );
    // Each tenth of a second (the last one is after the end), then after the play. With reverse, as in Manim, the text is off the stage, and
    // its parts have their points again, for the next time it shows. Without reverse, it stays
    // on the stage with no points.
    return `reverse ${String(reverse)}: ${each(24, seen)}, then ${after}, on stage ${String(onStage)}; errors ${String(errors.length)}`;
  });
  expect(await Promise.all(runs)).toMatchInlineSnapshot(`
    [
      "reverse true: 99999 99999 99999 99995 99952 99620 96300 73000 30000 99999, then 99999, on stage false; errors 0",
      "reverse false: 99999 99999 89999 59999 25999 02699 00369 00037 00003 00000, then 00000, on stage true; errors 0",
    ]
  `);
});

test("TransformMatchingShapes: parts with the same shape morph, at any place and size; the others fade", async () => {
  await using _run = await videoRun(await pageEngine());
  const source = m.VGroup(m.Square({ sideLength: 1 }), m.Rectangle({ width: 2, height: 1 }), m.Circle()).arrange();
  const target = m
    .VGroup(m.Rectangle({ width: 4, height: 2 }), m.Triangle(), m.Square({ sideLength: 3 }))
    .arrange(m.DOWN);
  const [square, rectangle, circle] = source.submobjects;
  const match = m.TransformMatchingShapes(source, target);
  match.begin();
  match.interpolate(1);
  expect(
    [square, rectangle, circle].map((p) =>
      p == null ? "" : `${p.width.toFixed(2)} x ${p.height.toFixed(2)}, opacity ${p.getStrokeOpacity().toFixed(2)}`,
    ),
  ).toMatchInlineSnapshot(`
    [
      "3.00 x 3.00, opacity 1.00",
      "4.00 x 2.00, opacity 1.00",
      "2.00 x 2.00, opacity 0.00",
    ]
  `);
  match.finish();
});
