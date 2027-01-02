// Manim CE's geometry in `m` (geometry.ts): arcs, curved arrows, tips, lines, angles,
// polygrams, shape matchers, labels, boolean operations and function graphs.
import { expect, test } from "vitest";

import { m } from "../src/index.ts";
import { videoRun } from "../src/commands.ts";
import { traceScene } from "../src/chapter-run.ts";
import { pageEngine } from "aula-engine/test";

/** Numbers rounded to 3 decimals, for snapshots. */
function r<T>(v: T): T {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the same shape with rounded numbers
  return JSON.parse(
    JSON.stringify(v, (_, x: unknown) => (typeof x === "number" ? Math.round(x * 1000) / 1000 + 0 : x)),
  ) as T;
}
function box(mob: m.Mobject): [m.Point, m.Point] | undefined | null {
  return r(mob.bounds());
}

test("ArcBetweenPoints and CurvedArrow bend counter-clockwise by TAU / 4", async () => {
  await using _run = await videoRun(await pageEngine());
  const arc = m.ArcBetweenPoints([-1, 0], [1, 0]);
  expect(r([arc.getStart(), arc.getEnd(), arc.getArcCenter()])).toMatchInlineSnapshot(`
    [
      [
        -1,
        0,
      ],
      [
        1,
        0,
      ],
      [
        0,
        1,
      ],
    ]
  `);
  const byRadius = m.ArcBetweenPoints([-1, 0], [1, 0], { radius: 2 });
  expect(r(byRadius.getArcCenter()[1])).toMatchInlineSnapshot(`1.732`);
  expect(() => m.ArcBetweenPoints([-1, 0], [1, 0], { radius: 0.5 })).toThrowErrorMatchingInlineSnapshot(
    `[AulaError: ArcBetweenPoints: the radius 0.5 is smaller than half the distance between the points (1)]`,
  );
  const curved = m.CurvedArrow([-2, 0], [2, 0], { angle: -m.TAU / 4 });
  expect(curved.hasTip()).toBe(true);
  expect(curved.length).toBe(2);
  expect(r(curved.getEnd())).toMatchInlineSnapshot(`
    [
      2,
      0,
    ]
  `);
  expect(r(curved.getTip().length)).toMatchInlineSnapshot(`0.35`);
  const double = m.CurvedDoubleArrow([-2, 0], [2, 0], { tipShapeStart: m.StealthTip });
  expect(double.hasStartTip()).toBe(true);
  expect(r([double.getStart(), double.getEnd()])).toMatchInlineSnapshot(`
    [
      [
        -2,
        0,
      ],
      [
        2,
        0,
      ],
    ]
  `);
});

test("Arrow takes pathArc and tipShape; scale keeps the tip size", async () => {
  await using _run = await videoRun(await pageEngine());
  const bent = m.Arrow([-2, 0], [2, 0], { pathArc: m.PI / 2 });
  expect(bent.hasTip()).toBe(true);
  expect(r(bent.getEnd())).toMatchInlineSnapshot(`
    [
      1.816,
      -0.169,
    ]
  `);
  const square = m.Arrow([-2, 0], [2, 0], { tipShape: m.ArrowSquareTip, buff: 0 });
  expect(r([square.getTip().tipPoint, square.getTip().getStrokeWidth()])).toMatchInlineSnapshot(`
    [
      [
        2,
        0,
      ],
      3,
    ]
  `);
  const plain = m.Arrow([-2, 0], [2, 0], { buff: 0 });
  const before = plain.getTip().length;
  plain.scale(0.5);
  expect(r([plain.getTip().length - before, plain.getStart(), plain.getEnd()])).toMatchInlineSnapshot(`
    [
      0,
      [
        -1,
        0,
      ],
      [
        1,
        0,
      ],
    ]
  `);
  expect(r(plain.getDefaultTipLength())).toMatchInlineSnapshot(`0.35`);
  const copy = plain.copy();
  expect(copy.hasTip()).toBe(true);
  expect(copy.getTip() === copy[1]).toBe(true);
  const double = m.DoubleArrow([-2, 0], [2, 0], { tipShapeEnd: m.ArrowCircleFilledTip });
  expect([double.hasTip(), double.hasStartTip(), double.getTips().length]).toEqual([true, true, 2]);
});

test("tips: base, tip point, vector, angle and length", async () => {
  await using _run = await videoRun(await pageEngine());
  const tips = [m.ArrowTriangleTip(), m.ArrowCircleTip(), m.ArrowSquareFilledTip(), m.StealthTip()];
  expect(r(tips.map((t) => [t.tipAngle, t.length]))).toMatchInlineSnapshot(`
    [
      [
        3.142,
        0.35,
      ],
      [
        0,
        0.35,
      ],
      [
        0.785,
        0.495,
      ],
      [
        0,
        0.175,
      ],
    ]
  `);
  expect(() => m.ArrowTip()).toThrowErrorMatchingInlineSnapshot(`[AulaError: ArrowTip: ArrowTip is abstract]`);
  const line = m.Line([0, 0], [2, 0]).addTip({ tipShape: m.StealthTip, atStart: true });
  expect(r([line.getStart(), line.getPoints()[0]])).toMatchInlineSnapshot(`
    [
      [
        0,
        0,
      ],
      [
        0.219,
        0,
      ],
    ]
  `);
  expect(line.popTips().length).toBe(1);
  expect(line.hasStartTip()).toBe(false);
});

test("Arc, Circle and the other arcs", async () => {
  await using _run = await videoRun(await pageEngine());
  const arc = m.Arc({ radius: 2, angle: m.PI, numComponents: 3, arcCenter: [1, 1] });
  expect(arc.getPoints().length).toBe(8);
  expect(r([arc.getArcCenter(), arc.stopAngle()])).toMatchInlineSnapshot(`
    [
      [
        1,
        1,
      ],
      3.142,
    ]
  `);
  const circle = m.Circle.fromThreePoints([1, 0], [0, 1], [-1, 0]);
  expect(r([circle.getCenter(), circle.width, circle.pointAtAngle(m.PI / 2)])).toMatchInlineSnapshot(`
    [
      [
        0,
        0,
      ],
      2,
      [
        0,
        1,
      ],
    ]
  `);
  const around = m.Circle().surround(m.Square({ sideLength: 2 }));
  expect(r(around.width)).toMatchInlineSnapshot(`3.394`);
  expect(box(m.Sector({ radius: 2 }))).toMatchInlineSnapshot(`
    [
      [
        0,
        0,
      ],
      [
        2,
        2,
      ],
    ]
  `);
  const ring = m.Annulus({ innerRadius: 1, outerRadius: 2 });
  expect([ring.getFillOpacity(), ring.getPoints().length]).toEqual([1, 64]);
  const dot = m.LabeledDot("42");
  expect([dot.length, r(dot.getFillColor())]).toMatchInlineSnapshot(`
    [
      2,
      "#FFFFFF",
    ]
  `);
  expect(r(m.AnnotationDot().getFillColor())).toMatchInlineSnapshot(`"#58C4DD"`);
  const lens = m.ArcPolygon([-1, 0], [1, 0], { angle: m.PI / 2 });
  expect([lens.arcs.length, lens.getPoints().length]).toEqual([2, 64]);
  const joined = m.ArcPolygonFromArcs(m.Arc({ angle: m.PI / 2 }), m.Arc({ startAngle: m.PI, angle: m.PI / 2 }));
  expect(joined.arcs.length).toBe(2);
  const tangent = m.TangentialArc(m.Line([-3, 0], [3, 0]), m.Line([0, -3], [0, 3]), 1);
  expect(r([tangent.getStart(), tangent.getEnd()])).toMatchInlineSnapshot(`
    [
      [
        0,
        1,
      ],
      [
        1,
        0,
      ],
    ]
  `);
});

test("Line methods, DashedLine, TangentLine and Elbow", async () => {
  await using _run = await videoRun(await pageEngine());
  const line = m.Line([0, 0], [2, 2]);
  expect(r([line.getSlope(), line.getProjection([2, 0])])).toMatchInlineSnapshot(`
    [
      1,
      [
        1,
        1,
      ],
    ]
  `);
  line.setAngle(0).setLength(4);
  expect(r([line.getStart(), line.getEnd()])).toMatchInlineSnapshot(`
    [
      [
        -0.586,
        0,
      ],
      [
        3.414,
        0,
      ],
    ]
  `);
  const bent = m.Line([-1, 0], [1, 0]).setPathArc(m.PI);
  expect(box(bent)).toMatchInlineSnapshot(`
    [
      [
        -1,
        -1,
      ],
      [
        1,
        0,
      ],
    ]
  `);
  const between = m.Line(m.Square().shift([-3, 0]), m.Square().shift([3, 0]));
  expect(r([between.getStart(), between.getEnd()])).toMatchInlineSnapshot(`
    [
      [
        -2,
        1,
      ],
      [
        2,
        1,
      ],
    ]
  `);
  const disc = m.Circle();
  const toRing = m.Line([4, 2], disc);
  expect(r(toRing.getEnd())).toEqual(r(disc.getBoundaryPoint([2, 1])));
  const toPoint = m.Line([4, 2], disc.getPointMobject([1, 1]));
  expect(r(toPoint.getEnd())).toEqual([1, 1]);
  const dashed = m.DashedLine([0, 0], [1, 0], { dashLength: 0.25, dashedRatio: 0.25 });
  expect(dashed.length).toBe(2);
  expect(r([dashed.submobjects[0]?.getEnd(), dashed.getFirstHandle(), dashed.getEnd()])).toMatchInlineSnapshot(`
    [
      [
        0.125,
        0,
      ],
      [
        0.042,
        0,
      ],
      [
        1,
        0,
      ],
    ]
  `);
  const tangent = m.TangentLine(m.Circle(), 0.25, { length: 2 });
  expect(r([tangent.getStart(), tangent.getEnd()])).toMatchInlineSnapshot(`
    [
      [
        1,
        1,
      ],
      [
        -1,
        1,
      ],
    ]
  `);
  expect(box(m.Elbow({ width: 1 }))).toMatchInlineSnapshot(`
    [
      [
        0,
        0,
      ],
      [
        1,
        1,
      ],
    ]
  `);
});

test("Angle and RightAngle", async () => {
  await using _run = await videoRun(await pageEngine());
  const [a, b] = [m.Line([0, 0], [2, 0]), m.Line([0, 0], [2, 2])];
  const angle = m.Angle(a, b, { dot: true });
  expect(r([angle.getValue({ degrees: true }), angle.length, angle.getLines().length])).toMatchInlineSnapshot(`
    [
      45,
      2,
      2,
    ]
  `);
  expect(r(m.Angle(a, b, { otherAngle: true }).getValue())).toMatchInlineSnapshot(`-5.498`);
  expect(r(m.Angle.fromThreePoints([1, 0], [0, 0], [0, 1]).getValue())).toMatchInlineSnapshot(`1.571`);
  const right = m.RightAngle(m.Line([-1, 0], [1, 0]), m.Line([0, -1], [0, 1]), { length: 0.5 });
  expect(r(right.getPoints().filter((_, i) => i % 4 === 0))).toMatchInlineSnapshot(`
    [
      [
        0.5,
        0,
      ],
      [
        0.5,
        0.5,
      ],
    ]
  `);
});

test("polygrams: groups, stars, grids, round corners, cutouts and hulls", async () => {
  await using _run = await videoRun(await pageEngine());
  const hexagram = m.RegularPolygram(6);
  expect(hexagram.getVertexGroups().map((g) => g.length)).toEqual([3, 3]);
  const star = m.Star(5, { innerRadius: 0.5, startAngle: 0 });
  expect(r(star.getVertices().slice(0, 2))).toMatchInlineSnapshot(`
    [
      [
        1,
        0,
      ],
      [
        0.405,
        0.294,
      ],
    ]
  `);
  expect(() => m.Star(4, { density: 2 })).toThrow("Star: density 2 does not fit 4 points");
  const grid = m.Rectangle({ width: 4, height: 2, gridXstep: 1, gridYstep: 1 });
  expect(grid.submobjects[0]?.submobjects.map((g) => g.length)).toEqual([3, 1]);
  // Manim's first positional argument is the colour.
  const blue = m.Rectangle(m.BLUE, { width: 3 });
  expect([blue.getColor(), blue.width, m.Rectangle({ color: m.BLUE }).getColor()]).toEqual([m.BLUE, 3, m.BLUE]);
  const square = m.Square({ sideLength: 2 });
  square.sideLength = 3;
  expect(r(square.width)).toBe(3);
  const rounded = m.Square().roundCorners({ radius: 0.5 });
  expect(box(rounded)).toMatchInlineSnapshot(`
    [
      [
        -1,
        -1,
      ],
      [
        1,
        1,
      ],
    ]
  `);
  const corners = m.RoundedRectangle({ cornerRadius: [0.5, 0] });
  expect(corners.getPoints().length).toBeGreaterThan(16);
  const hull = m.ConvexHull([0, 0], [2, 0], [1, 1], [2, 2], [0, 2]);
  expect(r(hull.getVertices())).toMatchInlineSnapshot(`
    [
      [
        0,
        0,
      ],
      [
        2,
        0,
      ],
      [
        2,
        2,
      ],
      [
        0,
        2,
      ],
    ]
  `);
  const cutout = m.Cutout(m.Square({ sideLength: 4 }), m.Circle(), { fillOpacity: 1 });
  expect(cutout.getPoints().length).toBe(16 + m.Circle().getPoints().length);
  const groups = m.Polygram(
    [
      [0, 0],
      [1, 0],
      [0, 1],
    ],
    [
      [2, 0],
      [3, 0],
      [2, 1],
    ],
  );
  expect(groups.getVertexGroups().length).toBe(2);
});

test("shape matchers: several mobjects, corner radius, Cross and Underline", async () => {
  await using _run = await videoRun(await pageEngine());
  const [a, b] = [m.Square().shift([-2, 0]), m.Circle().shift([2, 0])];
  const both = m.SurroundingRectangle(a, b, { buff: [0.5, 0], cornerRadius: 0.2 });
  expect(box(both)).toMatchInlineSnapshot(`
    [
      [
        -3.5,
        -1,
      ],
      [
        3.5,
        1,
      ],
    ]
  `);
  const back = m.BackgroundRectangle(a, b, { fillOpacity: 0.5 });
  back.pointwiseBecomePartial(back, 0, 0.5);
  expect(r([back.getFillOpacity(), back.getStrokeWidth()])).toEqual([0.25, 0]);
  expect(r(back.setStyle(1).getFillOpacity())).toBe(1);
  const cross = m.Cross(a);
  expect([cross.length, cross.getStrokeColor(), box(cross)]).toMatchInlineSnapshot(`
    [
      2,
      "#FC6255",
      [
        [
          -3,
          -1,
        ],
        [
          -1,
          1,
        ],
      ],
    ]
  `);
  const under = m.Underline(a);
  expect(r([under.width, under.getY()])).toMatchInlineSnapshot(`
    [
      2,
      -1.1,
    ]
  `);
});

test("labels on lines, arrows and polygrams", async () => {
  await using _run = await videoRun(await pageEngine());
  const label = m.Label("x");
  expect(label.length).toBe(3);
  const line = m.LabeledLine("1", { start: [-2, 0], end: [2, 0], labelPosition: 0.25 });
  expect(r(line.submobjects.at(-1)?.getCenter())).toMatchInlineSnapshot(`
    [
      -1,
      0,
    ]
  `);
  const arrow = m.LabeledArrow("2", { start: [-2, 0], end: [2, 0] });
  expect(arrow.hasTip()).toBe(true);
  const polygram = m.LabeledPolygram(
    [
      [0, 0],
      [4, 0],
      [4, 2],
      [0, 2],
    ],
    { label: "A" },
  );
  expect(r(polygram.submobjects.at(-1)?.getCenter())).toMatchInlineSnapshot(`
    [
      2,
      1,
    ]
  `);
});

test("boolean operations", async () => {
  await using _run = await videoRun(await pageEngine());
  const a = m.Square({ sideLength: 2 });
  const b = m.Square({ sideLength: 2 }).shift([1, 1]);
  expect(box(m.Union(a, b))).toMatchInlineSnapshot(`
    [
      [
        -1,
        -1,
      ],
      [
        2,
        2,
      ],
    ]
  `);
  expect(box(m.Intersection(a, b))).toMatchInlineSnapshot(`
    [
      [
        0,
        0,
      ],
      [
        1,
        1,
      ],
    ]
  `);
  // Manim CE 0.22.1: 7 and 13 cubics, with the closing cubic of length zero.
  const difference = m.Difference(a, b);
  expect(r(difference.getPoints().length / 4)).toBe(7);
  const exclusion = m.Exclusion(a, b, { fillOpacity: 1 });
  expect(r(exclusion.getPoints().length / 4)).toBe(13);
  const hole = m.Difference(m.Square({ sideLength: 4 }), m.Square({ sideLength: 2 }));
  expect(hole.getPoints().length / 4).toBe(8);
  expect(() => m.Union(a)).toThrowErrorMatchingInlineSnapshot(`[AulaError: Union: Union needs at least 2 Mobjects]`);
});

/** The curves of a path, one line each (`x,y` of the 4 points, to 3 decimals), in order. */
function curveLines(mob: m.Mobject): string {
  const ps = r(mob.getPoints());
  const lines: string[] = [];
  for (let i = 0; i + 3 < ps.length; i += 4)
    lines.push(
      ps
        .slice(i, i + 4)
        .map((p) => p.join(","))
        .join(" "),
    );
  return lines.join("\n");
}
/** Manim's curves, one line each, in Manim's order. */
function manim(curves: string): string {
  return curves
    .trim()
    .split("\n")
    .map((l) => l.trim())
    .join("\n");
}

/** The squares of #281 to #284: they share part of their top and bottom sides. */
function leftSquare(): m.Mobject {
  return m.Square().shift([-0.3, 0]);
}
function rightSquare(): m.Mobject {
  return m.Square().shift([0.3, 0]);
}

// The points of Manim CE 0.22.1 (skia-pathops 0.9.2), rounded to 3 decimals, in Manim's order:
// the same start, and the closing cubic of length zero where Manim has one (#471).
test("boolean operations have Manim CE 0.22.1's points in its order", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(curveLines(m.Union(m.Circle(), m.Circle().shift([1, 0])))).toBe(
    manim(`
2,0 2,0.265 1.895,0.52 1.707,0.707
1.707,0.707 1.52,0.895 1.265,1 1,1
1,1 0.823,1 0.651,0.953 0.5,0.866
0.5,0.866 0.349,0.953 0.177,1 0,1
0,1 -0.265,1 -0.52,0.895 -0.707,0.707
-0.707,0.707 -0.895,0.52 -1,0.265 -1,0
-1,0 -1,-0.265 -0.895,-0.52 -0.707,-0.707
-0.707,-0.707 -0.52,-0.895 -0.265,-1 0,-1
0,-1 0.177,-1 0.349,-0.953 0.5,-0.866
0.5,-0.866 0.651,-0.953 0.823,-1 1,-1
1,-1 1.265,-1 1.52,-0.895 1.707,-0.707
1.707,-0.707 1.895,-0.52 2,-0.265 2,0
2,0 2,0 2,0 2,0
`),
  );
  expect(curveLines(m.Union(m.Square(), m.Square().shift([1, 1])))).toBe(
    manim(`
2,2 1.333,2 0.667,2 0,2
0,2 0,1.667 0,1.333 0,1
0,1 -0.333,1 -0.667,1 -1,1
-1,1 -1,0.333 -1,-0.333 -1,-1
-1,-1 -0.333,-1 0.333,-1 1,-1
1,-1 1,-0.667 1,-0.333 1,0
1,0 1.333,0 1.667,0 2,0
2,0 2,0.667 2,1.333 2,2
`),
  );
  expect(curveLines(m.Intersection(m.Circle(), m.Square().shift([1, 1])))).toBe(
    manim(`
1,0 1,0.265 0.895,0.52 0.707,0.707
0.707,0.707 0.52,0.895 0.265,1 0,1
0,1 0,0.667 0,0.333 0,0
0,0 0.333,0 0.667,0 1,0
`),
  );
});

test("boolean operations of squares that share part of two sides, as Manim CE 0.22.1", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(curveLines(m.Difference(leftSquare(), rightSquare()))).toBe(
    manim(`
-0.7,-1 -0.7,-0.333 -0.7,0.333 -0.7,1
-0.7,1 -0.9,1 -1.1,1 -1.3,1
-1.3,1 -1.3,0.333 -1.3,-0.333 -1.3,-1
-1.3,-1 -1.1,-1 -0.9,-1 -0.7,-1
-0.7,-1 -0.7,-1 -0.7,-1 -0.7,-1
`),
  );
  expect(curveLines(m.Intersection(leftSquare(), rightSquare()))).toBe(
    manim(`
0.7,1 0.233,1 -0.233,1 -0.7,1
-0.7,1 -0.7,0.333 -0.7,-0.333 -0.7,-1
-0.7,-1 -0.233,-1 0.233,-1 0.7,-1
0.7,-1 0.7,-0.333 0.7,0.333 0.7,1
`),
  );
  expect(curveLines(m.Exclusion(leftSquare(), rightSquare()))).toBe(
    manim(`
1.3,1 1.1,1 0.9,1 0.7,1
0.7,1 0.7,0.333 0.7,-0.333 0.7,-1
0.7,-1 0.9,-1 1.1,-1 1.3,-1
1.3,-1 1.3,-0.333 1.3,0.333 1.3,1
-1.3,1 -1.3,0.333 -1.3,-0.333 -1.3,-1
-1.3,-1 -1.1,-1 -0.9,-1 -0.7,-1
-0.7,-1 -0.7,-0.333 -0.7,0.333 -0.7,1
-0.7,1 -0.9,1 -1.1,1 -1.3,1
-1.3,1 -1.3,1 -1.3,1 -1.3,1
`),
  );
  expect(curveLines(m.Union(leftSquare(), rightSquare()))).toBe(
    manim(`
1.3,1 0.433,1 -0.433,1 -1.3,1
-1.3,1 -1.3,0.333 -1.3,-0.333 -1.3,-1
-1.3,-1 -0.433,-1 0.433,-1 1.3,-1
1.3,-1 1.3,-0.333 1.3,0.333 1.3,1
`),
  );
});

test("a Transform from a boolean shape moves as in Manim CE 0.22.1 (#471)", async () => {
  await using _run = await videoRun(await pageEngine());
  // Manim: Transform(Difference(left, right), Square().shift(RIGHT)), interpolate(0.5). Manim
  // drops the closing cubic of length zero when it aligns the points, so 16 points stay.
  const source = m.Difference(leftSquare(), rightSquare(), { color: m.WHITE });
  const anim = m.Transform(source, m.Square().shift(m.RIGHT));
  anim.begin();
  anim.interpolate(0.5);
  expect(curveLines(source)).toBe(
    manim(`
0.65,0 0.317,0.333 -0.017,0.667 -0.35,1
-0.35,1 -0.45,0.667 -0.55,0.333 -0.65,0
-0.65,0 -0.317,-0.333 0.017,-0.667 0.35,-1
0.35,-1 0.45,-0.667 0.55,-0.333 0.65,0
`),
  );
});

test("function graphs", async () => {
  await using _run = await videoRun(await pageEngine());
  const parabola = m.FunctionGraph((x) => x * x, { xRange: [-1, 1, 0.5] });
  expect(r([parabola.getStart(), parabola.getEnd(), parabola.getPointFromFunction(0.5)])).toMatchInlineSnapshot(`
    [
      [
        -1,
        1,
      ],
      [
        1,
        1,
      ],
      [
        0.5,
        0.25,
      ],
    ]
  `);
  expect(parabola.getFunction()(3)).toBe(9);
  const curve = m.ParametricFunction((t) => [Math.cos(t), Math.sin(t)], {
    tRange: [0, m.PI, 0.1],
    discontinuities: [m.PI / 2],
    useSmoothing: false,
  });
  expect(r(curve.getPointFromFunction(0))).toEqual([1, 0]);
  expect(box(curve)).toMatchInlineSnapshot(`
    [
      [
        -1,
        0,
      ],
      [
        1,
        1,
      ],
    ]
  `);
  const circle = m.ImplicitFunction((x, y) => x * x + y * y - 4);
  const [lo, hi] = circle.bounds() ?? [m.ORIGIN, m.ORIGIN];
  expect([Math.abs(lo[0] + 2) < 0.05, Math.abs(hi[1] - 2) < 0.05]).toEqual([true, true]);
});

test("Vector.coordinateLabel and TipableVMobject", async () => {
  await using _run = await videoRun(await pageEngine());
  const v = m.Vector([2, 1]);
  const label = v.coordinateLabel();
  expect(label).toBeInstanceOf(m.MatrixMobject);
  expect([label.getRows().submobjects.length, label.getColumns().submobjects.length]).toEqual([2, 1]);
  expect(label.left()).toBeGreaterThan(2);
  const empty = m.TipableVMobject({ tipLength: 0.2 });
  expect([empty.hasPoints(), empty.getDefaultTipLength()]).toEqual([false, 0.2]);
  expect(() => empty.getTip()).toThrowErrorMatchingInlineSnapshot(`[AulaError: getTip: the Mobject has no tip]`);
});

/** `x` rounded to 6 decimals. */
const six = (x: number): string => String(Math.round(x * 1e6) / 1e6 + 0);
/** The point count and the first `n` points, rounded to 6 decimals. */
function points(mob: m.Mobject, n: number): string {
  const ps = mob.getPoints();
  const shown = ps.slice(0, n).map((p) => `[${p.map(six).join(", ")}]`);
  return `${String(ps.length)}: ${shown.join(" ")}`;
}

test("the arcs have Manim CE 0.22.1's points (#264)", async () => {
  await using _run = await videoRun(await pageEngine());
  expect({
    Circle: points(m.Circle({ radius: 1 }), 4),
    Ellipse: points(m.Ellipse({ width: 2, height: 1 }), 4),
    Dot: points(m.Dot(m.ORIGIN, { radius: 0.08 }), 4),
    AnnotationDot: points(m.AnnotationDot(), 2),
    AnnularSector: points(m.AnnularSector(), 1),
    Sector: points(m.Sector(), 1),
    VectorizedPoint: points(m.VectorizedPoint(), 1),
    ArrowCircleTip: points(m.ArrowCircleTip(), 4),
    ArrowCircleFilledTip: points(m.ArrowCircleFilledTip(), 4),
  }).toMatchInlineSnapshot(`
    {
      "AnnotationDot": "32: [0.104, 0] [0.104, 0.027583]",
      "AnnularSector": "72: [1, 0]",
      "ArrowCircleFilledTip": "32: [0.175, 0] [0.175, 0.046413] [0.156563, 0.090925] [0.123744, 0.123744]",
      "ArrowCircleTip": "32: [0.175, 0] [0.175, 0.046413] [0.156563, 0.090925] [0.123744, 0.123744]",
      "Circle": "32: [1, 0] [1, 0.265216] [0.894643, 0.51957] [0.707107, 0.707107]",
      "Dot": "32: [0.08, 0] [0.08, 0.021217] [0.071571, 0.041566] [0.056569, 0.056569]",
      "Ellipse": "32: [1, 0] [1, 0.132608] [0.894643, 0.259785] [0.707107, 0.353553]",
      "Sector": "72: [0, 0]",
      "VectorizedPoint": "1: [0, 0]",
    }
  `);
});

test("a polygon always closes, as Manim CE 0.22.1's Polygram (#462)", async () => {
  await using _run = await videoRun(await pageEngine());
  // Manim: Polygon(a, b, c, a) has 16 points; the last cubic has length zero. The tip of the
  // zero vector of ArrowVectorField(lambda p: p, x_range=[-1, 1, 1], y_range=[-1, 1, 1]) has
  // 12 points, all at the origin.
  const polygon = m.Polygon([-1, 0], [1, 0], [0, 1], [-1, 0]);
  const field = m.ArrowVectorField((p) => p, { xRange: [-1, 1, 1], yRange: [-1, 1, 1] });
  const zero = field.submobjects[4];
  expect({
    polygon: polygon.getPoints().length,
    closing: polygon.getPoints().slice(-4),
    zero: zero?.getFamily().map((mob) => mob.getPoints().length),
    centre: zero?.getCenter(),
  }).toEqual({
    polygon: 16,
    closing: [
      [-1, 0],
      [-1, 0],
      [-1, 0],
      [-1, 0],
    ],
    zero: [4, 12],
    centre: [0, 0],
  });
});

test("DoubleArrow sets its stroke width from the shaft between its tips, as Manim CE", async () => {
  await using _run = await videoRun(await pageEngine());
  const plain = m.DoubleArrow();
  const bent = m.DoubleArrow(m.LEFT, m.RIGHT, { tipShapeStart: m.StealthTip });
  expect([points(plain, 1), plain.getStrokeWidth(), bent.getStrokeWidth() < 6]).toMatchInlineSnapshot(`
    [
      "4: [-0.4, 0]",
      4,
      true,
    ]
  `);
});

/** The stroke and fill colours. */
const colors = (mob: m.Mobject): string => `${mob.getStrokeColor()} ${mob.getFillColor()}`;

test("the default colours are Manim CE's", async () => {
  await using _run = await videoRun(await pageEngine());
  expect({
    Circle: colors(m.Circle()),
    Ellipse: colors(m.Ellipse()),
    Polygon: colors(m.Polygon([0, 0], [1, 0], [0, 1])),
    Polygram: colors(
      m.Polygram([
        [0, 0],
        [1, 0],
        [0, 1],
      ]),
    ),
    RegularPolygram: colors(m.RegularPolygram(5)),
    RegularPolygon: colors(m.RegularPolygon(6)),
    Triangle: colors(m.Triangle()),
    Star: colors(m.Star()),
    ConvexHull: colors(m.ConvexHull([0, 0], [1, 0], [0, 1])),
    ArrowTriangleTip: colors(m.ArrowTriangleTip()),
    ArrowCircleTip: colors(m.ArrowCircleTip()),
    Square: colors(m.Square()),
    Arc: colors(m.Arc()),
    Line: colors(m.Line()),
    Dot: colors(m.Dot()),
    ArrowTip: colors(m.Arrow().getTip()),
  }).toMatchInlineSnapshot(`
    {
      "Arc": "#FFFFFF #FFFFFF",
      "ArrowCircleTip": "#FC6255 #FC6255",
      "ArrowTip": "#FFFFFF #FFFFFF",
      "ArrowTriangleTip": "#58C4DD #58C4DD",
      "Circle": "#FC6255 #FC6255",
      "ConvexHull": "#58C4DD #58C4DD",
      "Dot": "#FFFFFF #FFFFFF",
      "Ellipse": "#FC6255 #FC6255",
      "Line": "#FFFFFF #FFFFFF",
      "Polygon": "#58C4DD #58C4DD",
      "Polygram": "#58C4DD #58C4DD",
      "RegularPolygon": "#58C4DD #58C4DD",
      "RegularPolygram": "#58C4DD #58C4DD",
      "Square": "#FFFFFF #FFFFFF",
      "Star": "#58C4DD #58C4DD",
      "Triangle": "#58C4DD #58C4DD",
    }
  `);
});

test("CurvedDoubleArrow turns and scales its end tip with the path, as Manim CE", async () => {
  await using _run = await videoRun(await pageEngine());
  // Manim's put_start_and_end_on moves the whole family when the start tip goes on: the end tip
  // keeps its tip point and its place on the path, and shrinks with the path.
  const single = m.CurvedArrow([-1, 0], [1, 0]).getTip();
  const arrow = m.CurvedDoubleArrow([-1, 0], [1, 0]);
  const tip = arrow.getTip();
  const last = arrow.getPoints().at(-1) ?? m.ORIGIN;
  expect(r([tip.tipPoint, m.norm(m.sub(tip.base, last)), tip.length < single.length])).toMatchInlineSnapshot(`
    [
      [
        1,
        0,
      ],
      0,
      true,
    ]
  `);
});

test("DashedLine.addTip puts a tip on the end and keeps the dashes, as Manim CE", async () => {
  await using _run = await videoRun(await pageEngine());
  // A DashedLine has no points of its own: getEnd and getLastHandle read its dashes (#1241).
  const arrow = m.DashedLine([-2, 0], [2, 0]).addTip();
  const tip = arrow.getTip();
  expect(r([arrow.submobjects.length, arrow.submobjects.at(-1) === tip, tip.tipPoint, tip.base])).toEqual([
    41,
    true,
    [2, 0],
    [1.65, 0],
  ]);
  // The dashes now end at the base of the tip, and popTips gives back the whole line.
  expect(r(arrow.submobjects.at(-2)?.getEnd())).toEqual([1.65, 0]);
  expect(r([arrow.popTips().submobjects.length, arrow.getStart(), arrow.getEnd()])).toEqual([1, [-2, 0], [2, 0]]);
  // A dashed arrow draws with Create: its last frame has the dashes and the tip.
  const drawn = m.DashedLine([-2, 0], [2, 0]).addTip();
  const trace = traceScene((s) => s.play(m.Create(drawn), { runTime: 1 }), m.BLACK, {});
  expect(trace.at(-1)?.length).toBe(41);
});

test("putStartAndEndOn moves a DashedLine by its dashes, as Manim CE", async () => {
  await using _run = await videoRun(await pageEngine());
  const line = m.DashedLine([0, 0], [2, 0]).putStartAndEndOn([0, 0], [0, 3]);
  expect(r([line.getStart(), line.getEnd()])).toEqual([
    [0, 0],
    [0, 3],
  ]);
});

/** The message of the engine error of a method that needs points, on a Mobject with none. */
const noPoints = "has no points of its own";

test("getStart, getEnd and pointFromProportion need points of its own, as in Manim CE", async () => {
  await using _run = await videoRun(await pageEngine());
  const group = m.VGroup(m.Square());
  expect(() => group.getStart()).toThrow(noPoints);
  expect(() => group.getEnd()).toThrow(noPoints);
  expect(() => group.pointFromProportion(0.5)).toThrow(noPoints);
  expect(() => m.DashedLine().pointFromProportion(0.5)).toThrow(noPoints);
  expect(() => m.TipableVMobject().addTip()).toThrow(noPoints);
  // A DashedLine reads its ends from its dashes.
  expect(r(m.DashedLine().getEnd())).toEqual([1, 0]);
});

test("NumberLine is a Line: its ends, handles and tips are Manim CE's", async () => {
  await using _run = await videoRun(await pageEngine());
  const line = m.NumberLine({ xRange: [-2, 2, 1] });
  expect(r([line.getStart(), line.getEnd(), line.getFirstHandle(), line.getLastHandle()])).toEqual([
    [-2, 0],
    [2, 0],
    [-0.667, 0],
    [0.667, 0],
  ]);
  // addTip goes through the same path as a Line: the line stops at the base of the tip.
  line.addTip();
  expect(r([line.getEnd(), line.getTip().base, line.getLastHandle(), line.tip === line.getTip()])).toEqual([
    [2, 0],
    [1.65, 0],
    [0.433, 0],
    true,
  ]);
  expect(line.ticks.submobjects.length).toBe(5);
  // includeTip makes the same end tip.
  const withTip = m.NumberLine({ xRange: [-2, 2, 1], includeTip: true });
  expect(r([withTip.hasTip(), withTip.getEnd(), withTip.getLastHandle()])).toEqual([true, [2, 0], [0.433, 0]]);
  expect(r(withTip.copy().getTip().tipPoint)).toEqual([2, 0]);
});

test("Arc.getAngle is the angle the arc turns by, as Manim CE", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(r([m.Arc({ angle: 1 }).getAngle(), m.Circle().getAngle(), m.Sector({ angle: 2 }).copy().getAngle()])).toEqual([
    1, 6.283, 2,
  ]);
  expect(r(m.CurvedArrow([-1, 0], [1, 0]).getAngle())).toBe(1.571);
});
