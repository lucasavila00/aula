// A number that enters the engine is finite (packages/aula-engine/src/number-gate.ts). Each case is one kind of
// argument: a number, a point, a list, a tuple, an option of an object, a whole number, a method, an animation, and a
// value that a function of the video gives back.
import { expect, test } from "vitest";

import { pageEngine } from "aula-engine/test";
import { m } from "../src/index.ts";
import { videoRun } from "../src/commands.ts";

test("a number that is not finite is an error that names the call and the argument", async () => {
  await using _run = await videoRun(await pageEngine());
  const axes = m.Axes();
  const line = (x: number, y: number) => m.Line([0, 0], [x, y]);
  const wrong: [make: () => unknown, message: string][] = [
    [() => m.Circle({ radius: Infinity }), "Circle: radius must be a finite number; got the number Infinity"],
    [() => m.Dot().shift([NaN, 0]), "Mobject.shift: vector must be a point [x, y] of two finite numbers; got [NaN, 0]"],
    [
      () => m.Polygon([0, 0], [1, 0], [NaN, 1]),
      "Polygon: vertices[2] must be a point [x, y] of two finite numbers; got [NaN, 1]",
    ],
    [
      () =>
        m.Polygram(
          [[0, 0]],
          [
            [0, 0],
            [-Infinity, 1],
          ],
        ),
      "Polygram: vertexGroups[1][1] must be a point [x, y] of two finite numbers; got [-Infinity, 1]",
    ],
    [
      () => m.ArcPolygon([0, 0], [1, 0], [0, 1], { radius: NaN }),
      "ArcBetweenPoints: radius must be a finite number; got the number NaN",
    ],
    [
      () =>
        m.Square().applyMatrix([
          [NaN, 0],
          [0, 1],
        ]),
      "Mobject.applyMatrix: matrix[0] must be a finite number; got the number NaN",
    ],
    [
      () => m.Angle(line(1, 0), line(0, 1), { radius: NaN }),
      "Angle: radius must be a finite number; got the number NaN",
    ],
    [
      () => m.SurroundingRectangle(m.Dot(), { buff: [1, NaN] }),
      "SurroundingRectangle: buff must be a point [x, y] of two finite numbers; got [1, NaN]",
    ],
    [
      () => m.SurroundingRectangle(m.Dot(), { cornerRadius: NaN }),
      "SurroundingRectangle: cornerRadius must be a finite number; got the number NaN",
    ],
    [
      () => m.NumberLine({ xRange: [0, 3, 1], numbersToInclude: [1, NaN] }),
      "NumberLine: numbersToInclude[1] must be a finite number; got the number NaN",
    ],
    [() => m.Square().stretch(2, -1), "Mobject.stretch: dim must be 0 (x) or 1 (y); got the number -1"],
    [() => m.Square().getCoord(2), "Mobject.getCoord: dim must be 0 (x) or 1 (y); got the number 2"],
    [() => m.Square().lengthOverDim(2), "Mobject.lengthOverDim: dim must be 0 (x) or 1 (y); got the number 2"],
    [
      () => m.Square().replace(m.Dot(), { dimToMatch: 2, stretch: true }),
      "Mobject.replace: dimToMatch must be 0 (x) or 1 (y); got the number 2",
    ],
    [
      () => m.FadeTransform(m.Square(), m.Dot(), { dimToMatch: 2 }),
      "FadeTransform: dimToMatch must be 0 (x) or 1 (y); got the number 2",
    ],
    [
      // @ts-expect-error -- a point has two numbers
      () => m.Polygon([0, 0], [1, 0], [0, 1, 0]),
      "Polygon: vertices[2] must be a point [x, y] of two finite numbers; got [0, 1, 0]",
    ],
    [() => m.smooth(NaN), "a rate function: t must be a finite number; got the number NaN"],
    [() => m.ValueTracker(NaN), "ValueTracker: value must be a finite number; got the number NaN"],
    [
      () => m.ValueTracker(1).animate.setValue(NaN),
      "ValueTracker.animate.setValue: value must be a finite number; got the number NaN",
    ],
    [() => m.FadeIn(m.Dot(), { runTime: NaN }), "runTime: runTime must be a finite number; got the number NaN"],
    [() => axes.plot((x) => x, { xRange: [0, NaN, 1] }), "plot: xRange[1] must be a finite number; got the number NaN"],
    [() => axes.coordsToPoint(NaN, 1), "NumberLine.numberToPoint: number must be a finite number; got the number NaN"],
    [() => m.Square().applyFunction(([, y]) => [NaN, y]), "a point function: returned [NaN, 1] for the point [1, 1]"],
    [() => m.binarySearch(() => NaN, 1, 0, 2), "a number function: returned the number NaN for x = 0"],
  ];
  for (const [make, message] of wrong) expect(make).toThrow(expect.objectContaining({ message }));
});

test("a place where a function has no value is left out", async () => {
  await using _run = await videoRun(await pageEngine());
  const axes = m.Axes({ xRange: [-2, 2, 1], yRange: [-2, 2, 1] });
  // The samples are 0.1 apart: -2 to 2 is 41 of them, and 0 to 2 is 21.
  expect(axes.plot((x) => 1 / Math.round(x * 10)).getNumCurves()).toBe(39);
  expect(axes.plot(Math.sqrt).getNumCurves()).toBe(20);
  // Each colour is that of its own curve: -2 to -0.1 has no curve.
  const coloured = axes.plot(Math.sqrt, {
    colorscale: [
      [m.RED, 0.5],
      [m.BLUE, 0.6],
    ],
    colorscaleAxis: 0,
  });
  expect(coloured.submobjects.slice(0, 7).map((part) => part.getStrokeColor())).toEqual([
    m.RED,
    m.RED,
    m.RED,
    m.RED,
    m.RED,
    m.RED,
    m.BLUE,
  ]);
  const xs = axes
    .plotImplicitCurve((x, y) => y - Math.sqrt(x))
    .getPoints()
    .map(([x]) => axes.pointToCoords([x, 0])[0]);
  expect(Math.min(...xs)).toBeGreaterThan(-0.1);
  // A line of the field ends where the field has no value.
  const stream = m.StreamLines(([x]) => (x < 1 ? [1, 0] : [NaN, 0]), {
    virtualTime: 9,
    xRange: [0, 3],
    yRange: [0, 1],
  });
  expect(stream.getRight()[0]).toBeLessThan(1.1);
  // An infinite value has the colour of an end.
  const field = m.VectorField(() => [1, 1], { colorScheme: () => Infinity, colors: [m.RED, m.BLUE] });
  expect(field.posToColor([0, 0])).toBe(m.BLUE);
});

test("an animation that was already played is one error, in each place that reads it", async () => {
  await using _run = await videoRun(await pageEngine());
  const spin = m.FadeIn(m.Dot());
  m.AnimationGroup(spin);
  const consumed: unknown = expect.objectContaining({ code: "animation-consumed" });
  expect(() => spin.getRunTime()).toThrow(expect.objectContaining({ diagnostic: consumed }));
  expect(() => m.Loop(spin)).toThrow(expect.objectContaining({ diagnostic: consumed }));
});
