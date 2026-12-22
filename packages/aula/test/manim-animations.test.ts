// Manim CE's animations (#181): the classes that m did not have, the options and members of
// Animation, and the animations that you write as a subclass of m.Animation.
import { expect, test } from "vitest";

import { AulaThumbnail, AulaVideo, m, renderChapter, say, videoRun } from "../src/index.ts";
import { renderScene } from "../src/chapter-run.ts";
import { estimateNarration, narrationScript } from "aula-engine";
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

/** Runs `move` in a scene outside a chapter (the card), where Manim's run times hold, and
 * returns the lines that it logs. */
async function run(move: (s: m.Scene, log: (line: string) => void) => void): Promise<string[]> {
  const lines: string[] = [];
  const card = (s: m.Scene): void => {
    move(s, (line) => lines.push(line));
  };
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "moves",
      music: false,
      title: say`Moves`,
      theme: m.mergeTheme(theme, { picture: { card } }),
      chapters: [],
    }),
  );
  const narration = estimateNarration(tested, narrationScript(tested, project, [])[0] ?? [], "en");
  const drawn = renderChapter(project, 0, { voice: "aula/george", narration });
  expect(drawn.diagnostics.filter((d) => d.severity === "error").map((d) => d.message)).toEqual([]);
  return lines;
}

const fix = (x: number): string => (Math.abs(x) < 5e-3 ? 0 : x).toFixed(2);
const at = (p: m.Point): string => `[${fix(p[0])}, ${fix(p[1])}]`;

test("each new animation has Manim CE's default run time", async () => {
  await using _opened = await videoRun(await pageEngine());
  const lines = await run((s, log) => {
    const row = (name: string, make: () => m.Animation): void => {
      const start = s.time;
      s.play(make());
      log(`${name}: ${(s.time - start).toFixed(2)}`);
    };
    const box = m.Square();
    s.add(box);
    row("Wait", () => m.Wait());
    row("Wait(2)", () => m.Wait(2));
    row("FocusOn", () => m.FocusOn(box));
    row("ApplyPointwiseFunction", () => m.ApplyPointwiseFunction((p) => p, box));
    row("ApplyWave", () => m.ApplyWave(box));
    row("Homotopy", () => m.Homotopy((x, y) => [x, y], box));
    row("Rotating", () => m.Rotating(box));
    row("Broadcast", () => m.Broadcast(m.Circle()));
    row("Blink", () => m.Blink(box));
    row("LaggedStartMap", () => m.LaggedStartMap(m.FadeIn, m.VGroup(m.Dot(), m.Dot())));
    row("AddTextLetterByLetter, 5 letters", () => m.AddTextLetterByLetter(m.Text("hello")));
    row("ShowPassingFlash", () => m.ShowPassingFlash(m.Line()));
    row("Wiggle", () => m.Wiggle(box));
    row("ChangeSpeed, 2x", () => m.ChangeSpeed(m.Wait(2), { 0: 2, 1: 2 }));
  });
  expect(lines).toMatchInlineSnapshot(`
    [
      "Wait: 1.00",
      "Wait(2): 2.00",
      "FocusOn: 2.00",
      "ApplyPointwiseFunction: 3.00",
      "ApplyWave: 2.00",
      "Homotopy: 3.00",
      "Rotating: 5.00",
      "Broadcast: 3.00",
      "Blink: 1.50",
      "LaggedStartMap: 2.00",
      "AddTextLetterByLetter, 5 letters: 0.50",
      "ShowPassingFlash: 1.00",
      "Wiggle: 2.00",
      "ChangeSpeed, 2x: 1.00",
    ]
  `);
});

test("the ApplyMethod family morphs into a target that it makes when it begins", async () => {
  await using _opened = await videoRun(await pageEngine());
  const lines = await run((s, log) => {
    const box = m.Square({ sideLength: 1 });
    s.add(box);
    // oxlint-disable-next-line typescript/unbound-method -- Manim's ApplyMethod, always and fAlways take a method of a Mobject
    s.play(m.ApplyMethod(box.shift, m.RIGHT));
    log(`ApplyMethod(box.shift, RIGHT): ${at(box.getCenter())}`);
    s.play(m.ScaleInPlace(box, 2));
    log(`ScaleInPlace 2: width ${fix(box.width)}`);
    s.play(m.FadeToColor(box, "#FF0000"));
    log(`FadeToColor: ${box.getStrokeColor()}`);
    s.play(m.ApplyFunction((b) => b.moveTo([0, 1]), box));
    log(`ApplyFunction: ${at(box.getCenter())}`);
    s.play(
      m.ApplyMatrix(
        [
          [2, 0],
          [0, 1],
        ],
        box,
      ),
    );
    log(`ApplyMatrix [[2, 0], [0, 1]]: width ${fix(box.width)}, center ${at(box.getCenter())}`);
    s.play(m.ApplyComplexFunction(([a, b]) => [-b, a], box));
    log(`ApplyComplexFunction z * i: center ${at(box.getCenter())}`);
    s.play(m.ApplyPointwiseFunctionToCenter((p) => m.add(p, m.DOWN), box));
    log(`ApplyPointwiseFunctionToCenter: ${at(box.getCenter())}`);
    s.play(m.ShrinkToCenter(box));
    log(`ShrinkToCenter: width ${fix(box.width)}`);
    const a = m.Dot([-2, 0]);
    const b = m.Dot([2, 0]);
    const c = m.Dot([0, 2]);
    s.play(m.CyclicReplace(a, b, c));
    log(`CyclicReplace: ${at(a.getCenter())} ${at(b.getCenter())} ${at(c.getCenter())}`);
    s.play(m.Swap(a, b));
    log(`Swap: ${at(a.getCenter())} ${at(b.getCenter())}`);
    const late = m.Dot();
    // oxlint-disable-next-line typescript/unbound-method -- Manim's ApplyMethod, always and fAlways take a method of a Mobject
    const anim = m.ApplyMethod(late.shift, m.UP);
    late.moveTo([3, 0]);
    s.play(anim);
    log(`the target is made at the start: ${at(late.getCenter())}`);
  });
  expect(lines).toMatchInlineSnapshot(`
    [
      "ApplyMethod(box.shift, RIGHT): [1.00, 0.00]",
      "ScaleInPlace 2: width 2.00",
      "FadeToColor: #FF0000",
      "ApplyFunction: [0.00, 1.00]",
      "ApplyMatrix [[2, 0], [0, 1]]: width 4.00, center [0.00, 1.00]",
      "ApplyComplexFunction z * i: center [-1.00, 0.00]",
      "ApplyPointwiseFunctionToCenter: [-1.00, -1.00]",
      "ShrinkToCenter: width 0.00",
      "CyclicReplace: [2.00, 0.00] [0.00, 2.00] [-2.00, 0.00]",
      "Swap: [0.00, 2.00] [2.00, 0.00]",
      "the target is made at the start: [3.00, 1.00]",
    ]
  `);
});

test("ApplyComplexFunction moves the points in straight lines, as Manim CE 0.22.1 does (#328)", async () => {
  await using _opened = await videoRun(await pageEngine());
  const lines = await run((s, log) => {
    const box = m.Square({ sideLength: 2, color: m.WHITE });
    const probe = m.Dot();
    const atAlpha = (alpha: number): void => {
      if (Math.abs(alpha - 7 / 15) > 1e-9) return;
      const first = box.getPoints()[0] ?? m.ORIGIN;
      log(`alpha 7/15: first point [${first[0].toFixed(4)}, ${first[1].toFixed(4)}], width ${box.width.toFixed(4)}`);
    };
    s.play(
      m.ApplyComplexFunction(([re, im]) => [-im, re], box),
      m.UpdateFromAlphaFunc(probe, (_, alpha) => atAlpha(alpha), { rateFunc: m.linear }),
      { runTime: 1 },
    );
  });
  // Manim CE 0.22.1 at alpha 7/15: the first point is [0.16738092406936, 1], and the box is ±1.
  expect(lines).toEqual(["alpha 7/15: first point [0.1674, 1.0000], width 2.0000"]);
});

test("movement, rotation, numbers and updater animations end where Manim CE ends", async () => {
  await using _opened = await videoRun(await pageEngine());
  const lines = await run((s, log) => {
    const dot = m.Dot();
    s.play(m.MoveAlongPath(dot, m.Line([0, 0], [3, 1])));
    log(`MoveAlongPath: ${at(dot.getCenter())}`);
    const bar = m.Rectangle({ width: 2, height: 0.2 });
    s.play(m.Rotating(bar, { angle: m.PI / 2, runTime: 1 }));
    log(`Rotating π/2: width ${fix(bar.width)}, height ${fix(bar.height)}`);
    s.play(m.Rotate(bar, m.PI / 2, { aboutEdge: m.LEFT }));
    log(`Rotate about the left edge: ${at(bar.getCenter())}`);
    const n = m.DecimalNumber(0);
    s.play(m.ChangeDecimalToValue(n, 42));
    log(`ChangeDecimalToValue: ${n.getValue().toFixed(2)}`);
    s.play(m.ChangingDecimal(n, (t) => 10 * t));
    log(`ChangingDecimal: ${n.getValue().toFixed(2)}`);
    const line = m.Line([-1, 0], [1, 0]);
    s.play(m.Homotopy((x, y, _z, t) => [x, y + t], line));
    log(`Homotopy y + t: ${at(line.getCenter())}`);
    s.play(m.ComplexHomotopy(([x, y], t) => [x + t, y], line));
    log(`ComplexHomotopy z + t: ${at(line.getCenter())}`);
    s.play(m.PhaseFlow(() => [1, 0], line, { virtualTime: 2 }));
    log(`PhaseFlow [1, 0] for 2: ${at(line.getCenter())}`);
    const leader = m.Dot();
    const follower = m.Dot([1, 0]);
    s.add(follower);
    s.play(leader.animate.shift(m.UP), m.MaintainPositionRelativeTo(follower, leader));
    log(`MaintainPositionRelativeTo: ${at(follower.getCenter())}`);
    const seen: string[] = [];
    s.play(m.UpdateFromFunc(dot, () => seen.push("f"), { runTime: 0.5 }));
    log(`UpdateFromFunc calls: ${String(seen.length)}`);
    s.play(m.Wiggle(bar, { scaleValue: 2, nWiggles: 2 }));
    log(`Wiggle settles: ${at(bar.getCenter())}`);
  });
  expect(lines).toMatchInlineSnapshot(`
    [
      "MoveAlongPath: [3.00, 1.00]",
      "Rotating π/2: width 0.20, height 2.00",
      "Rotate about the left edge: [-0.10, 0.10]",
      "ChangeDecimalToValue: 42.00",
      "ChangingDecimal: 10.00",
      "Homotopy y + t: [0.00, 1.00]",
      "ComplexHomotopy z + t: [1.00, 1.00]",
      "PhaseFlow [1, 0] for 2: [3.00, 1.00]",
      "MaintainPositionRelativeTo: [1.00, 1.00]",
      "UpdateFromFunc calls: 32",
      "Wiggle settles: [-0.10, 0.10]",
    ]
  `);
});

test("UntypeWithCursor leaves the cursor on the stage, as Manim CE does (#329)", async () => {
  await using _opened = await videoRun(await pageEngine());
  const lines = await run((s, log) => {
    const text = m.Text("II", { color: m.WHITE });
    const cursor = m.Rectangle({ width: 0.05, height: 0.4, color: m.WHITE });
    s.add(text, cursor);
    s.play(m.UntypeWithCursor(text, cursor));
    const stage = s.getMobjectFamilyMembers();
    log(
      `text ${String(stage.includes(text))}, cursor ${String(stage.includes(cursor))}, fill ${fix(cursor.getFillOpacity())}, stroke ${fix(cursor.getStrokeOpacity())}`,
    );
  });
  // Manim CE 0.22.1 removes the text and keeps the cursor, with fill and stroke opacity 1.
  expect(lines).toEqual(["text false, cursor true, fill 1.00, stroke 1.00"]);
});

test("creation and text animations show the parts as in Manim CE", async () => {
  await using _opened = await videoRun(await pageEngine());
  const lines = await run((s, log) => {
    const word = m.Text("abc");
    const anim = m.AddTextLetterByLetter(word, { timePerChar: 0.5 });
    s.play(anim);
    log(`AddTextLetterByLetter: ${word.submobjects.map((l) => fix(l.getFillOpacity())).join(" ")}`);
    s.play(m.RemoveTextLetterByLetter(word));
    log(`RemoveTextLetterByLetter: on stage ${String(s.getMobjectFamilyMembers().includes(word))}`);
    const typed = m.Text("type");
    const cursor = m.Rectangle({ width: 0.05, height: 0.5 });
    s.play(m.TypeWithCursor(typed, cursor));
    log(`TypeWithCursor: the cursor is right of the text ${String(cursor.left() >= typed.submobjects[3]!.right())}`);
    const dots = m.VGroup(m.Dot([-1, 0]), m.Dot([0, 0]), m.Dot([1, 0]));
    s.play(m.ShowSubmobjectsOneByOne(dots));
    log(`ShowSubmobjectsOneByOne: ${dots.submobjects.map((d) => fix(d.getFillOpacity())).join(" ")}`);
    const shapes = m.VGroup(m.Square({ sideLength: 0.5 }).shift(m.LEFT), m.Square({ sideLength: 0.5 }).shift(m.RIGHT));
    s.play(m.SpiralIn(shapes));
    log(`SpiralIn: ${shapes.submobjects.map((x) => at(x.getCenter())).join(" ")}`);
    const box = m.Square();
    s.play(m.DrawBorderThenFill(box, { strokeColor: "#FF0000", strokeWidth: 8 }));
    log(`DrawBorderThenFill ends with the own style: ${box.getStrokeColor()} ${fix(box.getStrokeWidth())}`);
    s.play(m.Write(m.Text("gone"), { reverse: true }));
    s.play(m.Uncreate(box, { reverseRateFunction: false }));
    log(`Write(reverse) and Uncreate remove: ${String(s.getMobjectFamilyMembers().includes(box))}`);
    const flash = m.Line();
    s.play(m.ShowPassingFlash(flash, { timeWidth: 0.5 }));
    log(
      `ShowPassingFlash restores the path: ${fix(flash.getLength())}, on stage ${String(s.getMobjectFamilyMembers().includes(flash))}`,
    );
    const spun = m.Square();
    const added = m.Dot([3, 3]);
    s.play(m.SpinInFromNothing(spun, { pointColor: "#00FF00" }), m.Add(added));
    const stage = s.getMobjectFamilyMembers();
    log(
      `SpinInFromNothing and Add: on stage ${String(stage.includes(spun))} ${String(stage.includes(added))}, width ${fix(spun.width)}`,
    );
  });
  expect(lines).toMatchInlineSnapshot(`
    [
      "AddTextLetterByLetter: 1.00 1.00 1.00",
      "RemoveTextLetterByLetter: on stage false",
      "TypeWithCursor: the cursor is right of the text true",
      "ShowSubmobjectsOneByOne: 0.00 0.00 1.00",
      "SpiralIn: [-1.00, 0.00] [1.00, 0.00]",
      "DrawBorderThenFill ends with the own style: #FFFFFF 4.00",
      "Write(reverse) and Uncreate remove: false",
      "ShowPassingFlash restores the path: 2.00, on stage false",
      "SpinInFromNothing and Add: on stage true true, width 2.00",
    ]
  `);
});

test("updaters: always, fAlways, alwaysShift, alwaysRotate, turnAnimationIntoUpdater and TracedPath", async () => {
  await using _opened = await videoRun(await pageEngine());
  const lines = await run((s, log) => {
    const dot = m.Dot();
    const label = m.Text("x", { fontSize: 24 });
    // oxlint-disable-next-line typescript/unbound-method -- Manim's ApplyMethod, always and fAlways take a method of a Mobject
    m.always(label.nextTo, dot, m.UP);
    const value = m.ValueTracker(0);
    const n = m.DecimalNumber(0);
    // oxlint-disable-next-line typescript/unbound-method -- Manim's ApplyMethod, always and fAlways take a method of a Mobject
    m.fAlways(n.setValue, () => value.getValue());
    s.add(dot, label, n);
    s.play(dot.animate.moveTo([2, 0]), value.animate.setValue(5));
    log(`always(label.nextTo, dot, UP): above ${String(label.bottom() > dot.top())}, x ${fix(label.getX())}`);
    log(`fAlways(n.setValue, …): ${n.getValue().toFixed(2)}`);
    const mover = m.Dot();
    s.add(m.alwaysShift(mover, m.RIGHT, 1));
    s.wait(1);
    log(`alwaysShift 1 a second, 1 second: ${fix(mover.getX())}`);
    mover.clearUpdaters();
    const turner = m.Line([0, 0], [1, 0]);
    s.add(m.alwaysRotate(turner, m.PI / 2, { aboutPoint: m.ORIGIN }));
    s.wait(1);
    log(`alwaysRotate π/2 a second: angle ${fix(turner.getAngle())}`);
    turner.clearUpdaters();
    const box = m.Square({ sideLength: 1 });
    s.add(m.turnAnimationIntoUpdater(box.animate.shift(m.RIGHT)));
    s.wait(2);
    log(`turnAnimationIntoUpdater: ${at(box.getCenter())}, updaters ${String(box.getFamilyUpdaters().length > 0)}`);
    const spot = m.Dot();
    const trail = m.TracedPath(() => spot.getCenter());
    s.add(trail, spot);
    s.play(spot.animate.shift(m.RIGHT));
    log(`TracedPath ends at the dot: ${at(trail.getEnd())}`);
    const ring = m.AnimatedBoundary(m.Circle());
    s.add(ring);
    s.wait(1);
    log(`AnimatedBoundary has its two copies: ${String(ring.submobjects.length)}`);
  });
  expect(lines).toMatchInlineSnapshot(`
    [
      "always(label.nextTo, dot, UP): above true, x 2.00",
      "fAlways(n.setValue, …): 5.00",
      "alwaysShift 1 a second, 1 second: 1.00",
      "alwaysRotate π/2 a second: angle 1.57",
      "turnAnimationIntoUpdater: [1.00, 0.00], updaters false",
      "TracedPath ends at the dot: [1.00, 0.00]",
      "AnimatedBoundary has its two copies: 2",
    ]
  `);
});

test("cycleAnimation wraps to the start on the frame where the cycle ends, as in Manim CE (#330)", async () => {
  await using _opened = await videoRun(await pageEngine());
  const xs: number[] = [];
  renderScene((s) => {
    const square = m.Square({ sideLength: 1, color: m.WHITE });
    // oxlint-disable-next-line typescript/unbound-method -- Manim's ApplyMethod takes a method of a Mobject
    m.cycleAnimation(m.ApplyMethod(square.shift, m.RIGHT));
    s.add(square);
    const record = (): void => {
      xs.push(square.getPoints()[0]?.[0] ?? Number.NaN);
    };
    s.addUpdater(record);
    s.wait(2);
    s.removeUpdater(record);
  }, {});
  const frames = xs.slice(59, 62).map((x) => x.toFixed(4));
  // Manim CE 0.22.1 (at 60 fps): 0.5 + smooth(59/60) = 1.4987794292203243, then 0.5 (the corner
  // before the shift), then 0.5 + smooth(1/60) = 0.5012205707796759.
  expect(`frames 59 to 61: ${frames.join(" ")}`).toBe("frames 59 to 61: 1.4988 0.5000 0.5012");
});

test("Animation options and members: name, remover, introducer, rate functions, run time", async () => {
  await using _opened = await videoRun(await pageEngine());
  const box = m.Square();
  const a = m.FadeIn(box, { name: "in", runTime: 2 });
  const b = m.Uncreate(box);
  const c = m.Create(box, { rateFunc: m.linear, reverseRateFunction: true });
  expect({
    name: a.name,
    runTime: a.getRunTime(),
    fadeIn: [a.isIntroducer(), a.isRemover()],
    uncreate: [b.isIntroducer(), b.isRemover(), b.reverseRateFunction],
    rate: [c.getRateFunc() === m.linear, c.getSubAlpha(0.25, 0, 1)],
    mobjects: a.getAllMobjects().length,
    target: m.Indicate(box).createTarget()?.width,
    write: m.Write(m.Text("ab")).lagRatio,
    timings: m
      .LaggedStart(m.Wait(1), m.Wait(1), { lagRatio: 0.5 })
      .buildAnimationsWithTimings()
      .map(([, s, e]) => [s, e]),
  }).toMatchInlineSnapshot(`
    {
      "fadeIn": [
        true,
        false,
      ],
      "mobjects": 2,
      "name": "in",
      "rate": [
        true,
        0.75,
      ],
      "runTime": 2,
      "target": 2.4,
      "timings": [
        [
          0,
          1,
        ],
        [
          0.5,
          1.5,
        ],
      ],
      "uncreate": [
        false,
        true,
        true,
      ],
      "write": 0.2,
    }
  `);
  const set = m.Wait(1).setRunTime(3).setName("pause");
  expect([set.runTime, set.name]).toMatchInlineSnapshot(`
    [
      3,
      "pause",
    ]
  `);
});

test("an animation that you write: extend m.Animation or m.TransformAnimation", async () => {
  await using _opened = await videoRun(await pageEngine());
  class Spin extends m.Animation {
    override interpolateMobject(alpha: number): void {
      const start = this.startingMobject;
      if (start == null) return;
      this.mobject?.become(start).rotate(this.rateFunc(alpha) * m.PI);
    }
  }
  class Double extends m.TransformAnimation {
    override createTarget(): m.Mobject | undefined | null {
      return this.mobject?.copy().scale(2);
    }
  }
  const lines = await run((s, log) => {
    const bar = m.Rectangle({ width: 2, height: 0.2 });
    s.play(new Spin(bar, { runTime: 2, rateFunc: m.linear }));
    log(`Spin π: width ${fix(bar.width)}`);
    s.play(new Double(bar));
    log(`Double: width ${fix(bar.width)}`);
    s.play(m.Transform(bar, m.Circle(), { pathFunc: (a, b, t) => a.map((p, i) => m.interpolate(p, b[i] ?? p, t)) }));
    log(`Transform with pathFunc: width ${fix(bar.width)}`);
  });
  expect(lines).toMatchInlineSnapshot(`
    [
      "Spin π: width 2.00",
      "Double: width 4.00",
      "Transform with pathFunc: width 2.00",
    ]
  `);
});

test("errors name the animation", async () => {
  await using _opened = await videoRun(await pageEngine());
  const box = m.Square();
  expect(() => m.ApplyMethod((v: m.Point): m.Mobject => box.shift(v), m.UP)).toThrowErrorMatchingInlineSnapshot(
    `[AulaError: ApplyMethod: method must be a method of a Mobject, such as mob.shift]`,
  );
  expect(() => m.Transform(box)).toThrowErrorMatchingInlineSnapshot(`[AulaError: Transform: targetMobject is missing]`);
  expect(() => m.ApplyMatrix([[1, 2, 3]], box)).toThrowErrorMatchingInlineSnapshot(
    `[AulaError: ApplyMatrix: the matrix must be 2x2 or 3x3]`,
  );
  expect(() => m.AddTextLetterByLetter(m.VGroup())).toThrowErrorMatchingInlineSnapshot(
    `[AulaError: AddTextLetterByLetter: the text has no letters]`,
  );
});

/** The centres of the two squares of #430 on the 15 frames, then at progress 0.5. */
function pieceCentres(rateFunc?: m.RateFunc | null | undefined): number[][] {
  const src = m.VGroup(m.Square(), m.Square().shift([2, 0]));
  const dst = m.VGroup(m.Circle().shift([3, 0]), m.Circle().shift([5, 0]));
  const anim = m.FadeTransformPieces(src, dst, rateFunc == null ? {} : { rateFunc });
  anim.begin();
  const out: number[][] = [];
  for (const alpha of [...Array.from({ length: 15 }, (_, k) => (k + 1) / 15), 0.5]) {
    anim.interpolate(alpha);
    out.push([...(src.submobjects[0]?.getCenter() ?? []), ...(src.submobjects[1]?.getCenter() ?? [])]);
  }
  return out;
}
/** The frames where the first centre is not at `xs`, or the second is not 2 to the right
 * of it, on y = 0 (5 decimals). */
function offFrames(got: number[][], xs: number[]): string[] {
  const off = got.length === xs.length ? [] : [`${String(got.length)} frames, not ${String(xs.length)}`];
  got.forEach(([x1 = NaN, y1 = NaN, x2 = NaN, y2 = NaN], i) => {
    const x = xs[i] ?? NaN;
    const far = [x1 - x, y1, x2 - x - 2, y2].some((d) => !(Math.abs(d) < 1e-5));
    if (far) off.push(`frame ${String(i)}: [${String(x1)}, ${String(y1)}], [${String(x2)}, ${String(y2)}]`);
  });
  return off;
}

test("FadeTransformPieces follows its rate function, as Manim CE 0.22.1 does (#430)", async () => {
  await using _opened = await videoRun(await pageEngine());
  // Two squares fade into two circles. Manim's FadeTransformPieces is one transform: its
  // rate applies once to all the parts. The centre of the first square is 3 * rate(alpha),
  // and the second is 2 units to the right of it. Manim is not installed here: the values
  // come from Manim's code (`smooth` of manim/utils/rate_functions.py, inflection 10)
  // by hand. The cases `fadePieces` and `fadePiecesSquared` of the Manim parity test
  // check them against Manim.
  // The default rate, `smooth`: 3 * smooth((k + 1) / 15), then 3 * smooth(0.5).
  expect(
    offFrames(
      pieceCentres(),
      [
        0.01904, 0.05544, 0.12386, 0.24845, 0.46272, 0.79742, 1.24893, 1.75107, 2.20258, 2.53728, 2.75155, 2.87614,
        2.94456, 2.98096, 3, 1.5,
      ],
    ),
  ).toEqual([]);
  // `t => t * t`: 3 * ((k + 1) / 15) ** 2, then x = 0.75 at progress 0.5 (not 0.21031).
  expect(
    offFrames(
      pieceCentres((t) => t * t),
      [
        0.01333, 0.05333, 0.12, 0.21333, 0.33333, 0.48, 0.65333, 0.85333, 1.08, 1.33333, 1.61333, 1.92, 2.25333,
        2.61333, 3, 0.75,
      ],
    ),
  ).toEqual([]);
});

test("Create and Uncreate half way keep Manim's curve of no length at the curve start", async () => {
  await using _opened = await videoRun(await pageEngine());
  // Manim's pointwise_become_partial keeps the curves from floor(a·n) to floor(b·n): a square
  // half drawn has three curves, the third one a point at the corner (-1, -1).
  for (const make of [m.Create, m.Uncreate]) {
    const trace = renderScene((s) => s.play(make(m.Square({ sideLength: 2 })), { runTime: 1 }), {}).trace;
    const half = trace[29]?.[0]?.points ?? [];
    expect(half).toHaveLength(12);
    for (const p of half.slice(8)) expect(p).toEqual([-1, -1]);
  }
});
