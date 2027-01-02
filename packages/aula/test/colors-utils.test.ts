// Manim CE's colours, rate functions with their extra arguments, and the helpers of bezier,
// paths, simple_functions and space_ops.
import { expect, test } from "vitest";

import { m } from "../src/index.ts";
import { videoRun } from "../src/commands.ts";
import { pageEngine } from "aula-engine/test";

const round = (x: number): number => Math.round(x * 1e4) / 1e4;
const roundAll = (v: unknown): unknown => (typeof v === "number" ? round(v) : Array.isArray(v) ? v.map(roundAll) : v);

test("the CE palette, PURE_YELLOW and the colour modules", async () => {
  await using _run = await videoRun(await pageEngine());
  expect([m.YELLOW, m.PURE_YELLOW, m.BLUE, m.BLUE_E, m.GREY, m.XKCD.AVOCADO, m.X11.ALICEBLUE]).toMatchInlineSnapshot(`
    [
      "#F7D96F",
      "#FFFF00",
      "#58C4DD",
      "#236B8E",
      "#888888",
      "#90B134",
      "#F0F8FF",
    ]
  `);
  expect(m.SurroundingRectangle(m.Square()).getStrokeColor()).toBe(m.PURE_YELLOW);
});

test("ManimColor parses as CE does and converts", async () => {
  await using _run = await videoRun(await pageEngine());
  const c = m.ManimColor("#F00");
  expect([
    c.toHex(),
    m.ManimColor("blue_c").toHex(),
    m.ManimColor(0x00ff00).toHex(),
    m.ManimColor([0.5, 0.25, 1.5]).toRgb(),
    m.ManimColor([255, 0, 0]).toIntRgb(),
    m.ManimColor("#FF000080").toRgba(),
    c.toHex(true),
    c.darker().toHex(),
    c.lighter(0.5).toHex(),
    c.invert().toHex(),
    c.contrasting().toHex(),
    c.opacity(0.5).toRgba(),
    c.toHsv(),
    c.toHsl(),
    m.ManimColor.fromHsv([1 / 3, 1, 1]).toHex(),
    m.ManimColor.fromHsl([2 / 3, 1, 0.5]).toHex(),
    String(c),
    c.equals(m.ManimColor("#FF0000")),
    m.RGBA.fromHex("#00F").toHex(),
  ]).toMatchInlineSnapshot(`
    [
      "#FF0000",
      "#58C4DD",
      "#00FF00",
      [
        0.00196078431372549,
        0.000980392156862745,
        0.0058823529411764705,
      ],
      [
        255,
        0,
        0,
      ],
      [
        1,
        0,
        0,
        0.5019607843137255,
      ],
      "#FF0000FF",
      "#CC0000",
      "#FF7F7F",
      "#00FFFF",
      "#FFFFFF",
      [
        1,
        0,
        0,
        0.5,
      ],
      [
        0,
        1,
        1,
      ],
      [
        0,
        1,
        0.5,
      ],
      "#00FF00",
      "#0000FF",
      "#FF0000",
      true,
      "#0000FF",
    ]
  `);
  expect(() => m.ManimColor("violet")).toThrow(
    expect.objectContaining({
      message: 'ManimColor: no colour is named "violet"',
      hint: 'write "#RRGGBB", 0xRRGGBB, a list of 3 or 4 numbers such as [0.5, 0, 1], or the name of a colour of m such as "blue_c"',
    }),
  );
});

test("HSV keeps hue, saturation and value", async () => {
  await using _run = await videoRun(await pageEngine());
  const hsv = m.HSV([0, 1, 1]);
  hsv.hue = 0.5;
  expect([hsv.toHex(), hsv.h, hsv.s, hsv.v, m.ManimColor(m.RED).into(m.HSV).value]).toMatchInlineSnapshot(`
    [
      "#00FFFF",
      0.5,
      1,
      1,
      0.9882352941176471,
    ]
  `);
});

test("colour functions give #RRGGBB strings", async () => {
  await using _run = await videoRun(await pageEngine());
  expect([
    m.interpolateColor(m.BLACK, m.WHITE, 0.5),
    m.averageColor(m.PURE_RED, m.PURE_BLUE),
    m.colorGradient([m.PURE_RED, m.PURE_BLUE], 3),
    m.invertColor(m.WHITE),
    m.rgbToColor([1, 0.5, 0]),
    m.rgbaToColor([1, 0, 0, 1]),
    m.hexToRgb("#00FF00"),
    m.colorToIntRgba(m.PURE_RED, 0.5),
    m.RandomColorGenerator(42, [m.RED, m.BLUE]).next(),
    m.randomBrightColor().length,
  ]).toMatchInlineSnapshot(`
    [
      "#7F7F7F",
      "#7F007F",
      [
        "#FF0000",
        "#7F007F",
        "#0000FF",
      ],
      "#000000",
      "#FF7F00",
      "#FF0000",
      [
        0,
        1,
        0,
      ],
      [
        255,
        0,
        0,
        127,
      ],
      "#58C4DD",
      7,
    ]
  `);
  const a = m.RandomColorGenerator(7);
  const b = m.RandomColorGenerator(7);
  expect([a.next(), a.next()]).toEqual([b.next(), b.next()]);
});

/** The first three colours of `randomColor` in a new run. */
async function randomColors(): Promise<string[]> {
  await using _run = await videoRun(await pageEngine());
  return [m.randomColor(), m.randomColor(), m.randomColor()];
}

test("randomColor starts again from seed 0 in each run, as RandomColorGenerator() does", async () => {
  const first = await randomColors();
  expect(await randomColors()).toEqual(first);
  await using _run = await videoRun(await pageEngine());
  const generator = m.RandomColorGenerator();
  expect([generator.next(), generator.next(), generator.next()]).toEqual(first);
});

test("rate functions take CE's extra arguments", async () => {
  await using _run = await videoRun(await pageEngine());
  const ts = [-0.1, 0, 0.25, 0.5, 0.75, 1, 1.1];
  expect(ts.map((t) => m.smooth(t, 10))).toEqual(ts.map((t) => m.smooth(t)));
  expect(m.smooth(0.25, 9.999999)).toBeCloseTo(m.smooth(0.25), 5);
  expect(m.thereAndBack(0.25, 10.000001)).toBeCloseTo(m.thereAndBack(0.25), 5);
  expect(m.rushInto(0.4, 10.000001)).toBeCloseTo(m.rushInto(0.4), 5);
  expect(m.rushFrom(0.4, 10.000001)).toBeCloseTo(m.rushFrom(0.4), 5);
  expect(m.thereAndBackWithPause(0.2, 1 / 3 + 1e-9)).toBeCloseTo(m.thereAndBackWithPause(0.2), 5);
  expect(
    roundAll([
      m.smooth(0.25, 4),
      m.thereAndBackWithPause(0.5, 0.5),
      m.smoothstep(0.25),
      m.smootherstep(0.25),
      m.smoothererstep(0.25),
      m.runningStart(0.25),
      m.notQuiteThere()(1),
      m.wiggle(0.25),
      m.squishRateFunc(m.linear, 0.2, 0.6)(0.4),
      m.lingering(0.4),
      m.lingering(0.9),
      m.exponentialDecay(0.1),
    ]),
  ).toMatchInlineSnapshot(`
    [
      0.1966,
      1,
      0.1563,
      0.1035,
      0.0706,
      -0.1766,
      0.7,
      0.5,
      0.5,
      0.5,
      1,
      0.6321,
    ]
  `);
});

test("bezier helpers", async () => {
  await using _run = await videoRun(await pageEngine());
  const curve: m.Point[] = [
    [0, 0],
    [1, 2],
    [3, 2],
    [4, 0],
  ];
  expect(
    roundAll([
      m.bezier(curve)(0.5),
      m.partialBezierPoints(curve, 0, 0.5),
      m.splitBezier(curve, 0.5).length,
      m.subdivideBezier(curve, 2),
      m.bezierRemap([curve], 2).length,
      m.interpolate(2, 4, 0.25),
      m.interpolate([0, 0], [2, 4], 0.5),
      m.integerInterpolate(0, 10, 0.37),
      m.mid([0, 0], [2, 2]),
      m.inverseInterpolate(2, 4, 3),
      m.matchInterpolate(0, 100, 0, 1, 0.3),
      m.isClosed([
        [0, 0],
        [1, 1],
        [0, 0],
      ]),
      m.proportionsAlongBezierCurveForPoint([2, 1.5], curve),
      m.pointLiesOnBezier([2, 1], curve),
      m.getSmoothCubicBezierHandlePoints([
        [0, 0],
        [1, 1],
        [2, 0],
      ]),
      m.getSmoothCubicBezierHandlePoints([
        [0, 0],
        [1, 1],
        [2, 0],
        [0, 0],
      ]),
    ]),
  ).toMatchInlineSnapshot(`
    [
      [
        2,
        1.5,
      ],
      [
        [
          0,
          0,
        ],
        [
          0.5,
          1,
        ],
        [
          1.25,
          1.5,
        ],
        [
          2,
          1.5,
        ],
      ],
      8,
      [
        [
          0,
          0,
        ],
        [
          0.5,
          1,
        ],
        [
          1.25,
          1.5,
        ],
        [
          2,
          1.5,
        ],
        [
          2,
          1.5,
        ],
        [
          2.75,
          1.5,
        ],
        [
          3.5,
          1,
        ],
        [
          4,
          0,
        ],
      ],
      2,
      2.5,
      [
        1,
        2,
      ],
      [
        3,
        0.7,
      ],
      [
        1,
        1,
      ],
      0.5,
      30,
      true,
      [
        0.5,
      ],
      false,
      [
        [
          [
            0.3333,
            0.5,
          ],
          [
            1.3333,
            1,
          ],
        ],
        [
          [
            0.6667,
            1,
          ],
          [
            1.6667,
            0.5,
          ],
        ],
      ],
      [
        [
          [
            -0.3333,
            0.3333,
          ],
          [
            1.6667,
            1,
          ],
          [
            1.6667,
            -0.3333,
          ],
        ],
        [
          [
            0.3333,
            1,
          ],
          [
            2.3333,
            0.3333,
          ],
          [
            0.3333,
            -0.3333,
          ],
        ],
      ],
    ]
  `);
});

test("paths, simple functions and 2D space_ops", async () => {
  await using _run = await videoRun(await pageEngine());
  const starts: m.Point[] = [[0, 0]];
  const ends: m.Point[] = [[2, 0]];
  expect(
    roundAll([
      m.straightPath()(starts, ends, 0.5),
      m.counterclockwisePath()(starts, ends, 0.5),
      m.clockwisePath()(starts, ends, 0.5),
      m.pathAlongArc(m.PI / 2)(starts, ends, 1),
      m.binarySearch((x) => x * x + 3 * x + 1, 11, 0, 5),
      m.binarySearch((x) => x * x + 3 * x + 1, 71, 0, 5),
      m.choose(5, 2),
      m.clip(15, 1, 10),
      m.sigmoid(0),
      m.rotateVector(m.RIGHT, m.PI / 2),
      m.rotationAboutZ(m.PI / 2),
      m.thickDiagonal(3),
      m.angleOfVector(m.UP),
      m.angleBetweenVectors(m.RIGHT, m.UL),
      m.normalize([3, 4]),
      m.normalize([0, 0], m.UP),
      m.compassDirections(4),
      m.regularVertices(3),
      m.complexFuncToR3Func(([re, im]) => [-im, re])([1, 0]),
      m.centerOfMass([
        [0, 0],
        [2, 0],
        [1, 3],
      ]),
      m.midpoint([0, 0], [2, 2]),
      m.findIntersection([[0, 0]], [m.RIGHT], [[1, -1]], [m.UP]),
      m.lineIntersection(
        [
          [0, 0],
          [1, 1],
        ],
        [
          [0, 1],
          [1, 0],
        ],
      ),
      m.getWindingNumber([
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
      ]),
      m.shoelaceDirection([
        [0, 0],
        [1, 0],
        [1, 1],
      ]),
      m.cross2d(m.RIGHT, m.UP),
      m.perpendicularBisector([
        [0, 0],
        [2, 0],
      ]),
      [m.X_AXIS, m.DEFAULT_STROKE_WIDTH, m.SCALE_FACTOR_PER_FONT_POINT, m.LineJointType.ROUND, m.ITALIC],
    ]),
  ).toMatchInlineSnapshot(`
    [
      [
        [
          1,
          0,
        ],
      ],
      [
        [
          1,
          -1,
        ],
      ],
      [
        [
          1,
          1,
        ],
      ],
      [
        [
          2,
          0,
        ],
      ],
      2,
      undefined,
      10,
      10,
      0.5,
      [
        0,
        1,
      ],
      [
        [
          0,
          -1,
        ],
        [
          1,
          0,
        ],
      ],
      [
        [
          1,
          1,
          0,
        ],
        [
          1,
          1,
          1,
        ],
        [
          0,
          1,
          1,
        ],
      ],
      1.5708,
      2.3562,
      [
        0.6,
        0.8,
      ],
      [
        0,
        1,
      ],
      [
        [
          1,
          0,
        ],
        [
          0,
          1,
        ],
        [
          -1,
          0,
        ],
        [
          -0,
          -1,
        ],
      ],
      [
        [
          [
            0,
            1,
          ],
          [
            -0.866,
            -0.5,
          ],
          [
            0.866,
            -0.5,
          ],
        ],
        1.5708,
      ],
      [
        -0,
        1,
      ],
      [
        1,
        1,
      ],
      [
        1,
        1,
      ],
      [
        [
          1,
          0,
        ],
      ],
      [
        0.5,
        0.5,
      ],
      1,
      "CCW",
      1,
      [
        [
          1,
          2,
        ],
        [
          1,
          -2,
        ],
      ],
      [
        [
          1,
          0,
        ],
        4,
        0.001,
        "ROUND",
        "ITALIC",
      ],
    ]
  `);
  expect(() =>
    m.lineIntersection(
      [
        [0, 0],
        [1, 0],
      ],
      [
        [0, 1],
        [1, 1],
      ],
    ),
  ).toThrow("the lines are parallel");
});

/** A function of chapter code with no types. */
const wrong: unknown = () => "two";

test("a function that gives a wrong value to the engine is an error with the value", async () => {
  await using _run = await videoRun(await pageEngine());
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the wrong value is the subject
  const field = wrong as () => m.Point;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the wrong value is the subject
  const number = wrong as () => number;
  expect(() => m.binarySearch(number, 1, 0, 4)).toThrowErrorMatchingInlineSnapshot(
    `[CallbackError: a number function: returned the string "two" for x = 0]`,
  );
  expect(() => m.StreamLines(field)).toThrowErrorMatchingInlineSnapshot(
    `[CallbackError: a field function: returned the string "two" for the point [-8.058392697828822, -4.124917563574854]]`,
  );
});
