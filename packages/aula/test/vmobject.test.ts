// Manim CE's VMobject in m (#181): m.VMobject(), the path methods, the curve measures, the
// style methods, cap and joint styles, and applyFunction with Manim's handle scaling.
import { expect, test } from "vitest";

import { m } from "../src/index.ts";
import { videoRun } from "../src/commands.ts";
import { pageEngine } from "aula-engine/test";

const round = (p: readonly number[]) => p.map((x) => Number(x.toFixed(3)));

test("a path from startNewPath, addLineTo, addQuadraticBezierCurveTo and closePath", async () => {
  await using _run = await videoRun(await pageEngine());
  const path = m.VMobject({ strokeWidth: 2 });
  const started = [path.hasNewPathStarted(), path.getNumPoints()];
  path.startNewPath([0, 0]);
  const pending = [path.hasNewPathStarted(), path.getNumPoints(), path.hasPoints()];
  path.addLineTo([2, 0]).addQuadraticBezierCurveTo([2, 2], [0, 2]).closePath();
  expect({
    started,
    pending,
    curves: path.getNumCurves(),
    closed: path.isClosed(),
    anchors: path.getStartAnchors().map(round),
    last: round(path.getLastPoint()),
    stroke: path.getStrokeWidth(),
    direction: path.getDirection(),
  }).toMatchInlineSnapshot(`
    {
      "anchors": [
        [
          0,
          0,
        ],
        [
          2,
          0,
        ],
        [
          0,
          2,
        ],
      ],
      "closed": true,
      "curves": 3,
      "direction": "CCW",
      "last": [
        0,
        0,
      ],
      "pending": [
        true,
        1,
        true,
      ],
      "started": [
        false,
        0,
      ],
      "stroke": 2,
    }
  `);
  expect(() => m.VMobject().addLineTo([1, 1])).toThrow("the Mobject has no points");
  expect(() => m.VMobject({ nPointsPerCubicCurve: 3 })).toThrow("nPointsPerCubicCurve must be 4");
});

test("corners, smooth and jagged anchors, subpaths and smooth curves", async () => {
  await using _run = await videoRun(await pageEngine());
  const zigzag = m.VMobject().setPointsAsCorners([
    [0, 0],
    [1, 1],
    [2, 0],
  ]);
  const jagged = zigzag.getAnchorsAndHandles()[1].map(round);
  zigzag.makeSmooth();
  const smooth = zigzag.getAnchorsAndHandles()[1].map(round);
  const two = m.VMobject().setPointsAsCorners([
    [0, 0],
    [1, 0],
  ]);
  two.startNewPath([3, 0]).addPointsAsCorners([
    [4, 0],
    [4, 1],
  ]);
  const curve = m.VMobject().setPointsAsCorners([
    [0, 0],
    [1, 0],
  ]);
  curve.addSmoothCurveTo([2, 1]);
  expect({
    jagged,
    smooth,
    subpaths: two.getSubpaths().map((p) => p.length),
    split: two.getSubpathSplitIndicesFromPoints(two.getPoints()),
    smoothCurve: curve.getNthCurvePoints(1).map(round),
    remade: zigzag.makeJagged().getAnchorsAndHandles()[1].map(round),
  }).toMatchInlineSnapshot(`
    {
      "jagged": [
        [
          0.333,
          0.333,
        ],
        [
          1.333,
          0.667,
        ],
      ],
      "remade": [
        [
          0.333,
          0.333,
        ],
        [
          1.333,
          0.667,
        ],
      ],
      "smooth": [
        [
          0.333,
          0.5,
        ],
        [
          1.333,
          1,
        ],
      ],
      "smoothCurve": [
        [
          1,
          0,
        ],
        [
          1.333,
          0,
        ],
        [
          2,
          0.667,
        ],
        [
          2,
          1,
        ],
      ],
      "split": [
        [
          0,
          4,
        ],
        [
          4,
          12,
        ],
      ],
      "subpaths": [
        4,
        8,
      ],
    }
  `);
});

test("curve measures: lengths, functions, anchors, subcurve and direction", async () => {
  await using _run = await videoRun(await pageEngine());
  const square = m.Square({ sideLength: 2 });
  const line = m.Line([0, 0], [3, 0]);
  const [f, length] = line.getNthCurveFunctionWithLength(0);
  expect({
    arc: Number(square.getArcLength().toFixed(3)),
    pieces: line.getNthCurveLengthPieces(0, 4).map((x) => Number(x.toFixed(3))),
    length: Number(length.toFixed(3)),
    half: round(f(0.5)),
    functions: square.getCurveFunctions().length,
    anchors: line.getAnchors().map(round),
    sub: square.getSubcurve(0, 0.25).getPoints().length,
    direction: [square.getDirection(), square.copy().reverseDirection().getDirection()],
    forced: square.copy().forceDirection("CW").getDirection(),
    equal: [line.considerPointsEquals([0, 0], [0, 1e-7]), line.considerPointsEquals([0, 0], [0, 1e-3])],
  }).toMatchInlineSnapshot(`
    {
      "anchors": [
        [
          0,
          0,
        ],
        [
          3,
          0,
        ],
      ],
      "arc": 8,
      "direction": [
        "CCW",
        "CW",
      ],
      "equal": [
        true,
        false,
      ],
      "forced": "CW",
      "functions": 4,
      "half": [
        1.5,
        0,
      ],
      "length": 3,
      "pieces": [
        1,
        1,
        1,
      ],
      "sub": 8,
    }
  `);
});

test("insertNCurves, resizePoints, appendVectorizedMobject and scaleHandleToAnchorDistances", async () => {
  await using _run = await videoRun(await pageEngine());
  const line = m.Line([0, 0], [4, 0]);
  line.insertNCurves(3);
  const joined = m.Line([0, 0], [1, 0]).appendVectorizedMobject(m.Line([2, 0], [3, 0]));
  const handles = m.Line([0, 0], [3, 0]).scaleHandleToAnchorDistances(0.5).getAnchorsAndHandles()[1];
  expect({
    curves: line.getNumCurves(),
    starts: line.getStartAnchors().map(round),
    resized: m.Line().resizePoints(8).getNumPoints(),
    joined: joined.getSubpaths().length,
    handles: handles.map(round),
  }).toMatchInlineSnapshot(`
    {
      "curves": 4,
      "handles": [
        [
          0.5,
          0,
        ],
      ],
      "joined": 2,
      "resized": 8,
      "starts": [
        [
          0,
          0,
        ],
        [
          1,
          0,
        ],
        [
          2,
          0,
        ],
        [
          3,
          0,
        ],
      ],
    }
  `);
});

test("style: setStyle, getStyle, matchStyle, rgbas, family flags and scaleStroke", async () => {
  await using _run = await videoRun(await pageEngine());
  const a = m.Square().setStyle({ fillColor: "#FF0000", fillOpacity: 0.5, strokeWidth: 8 });
  const b = m.VGroup(m.Circle(), m.Circle()).matchStyle(a);
  const parent = m.Square().add(m.Circle());
  parent.setFill("#00FF00", { opacity: 1, family: false }).setOpacity(0.5, { family: false });
  const scaled = m.Square().scale(2, { scaleStroke: true });
  expect({
    style: a.getStyle(),
    matched: b.submobjects.map((c) => [c.getFillColor(), c.getStrokeWidth()]),
    rgbas: a.getFillRgbas(),
    stroke: a.getStrokeRgbas(),
    parent: [parent.getFillColor(), parent.getFillOpacity(), parent[1]?.getFillOpacity()],
    scaled: scaled.getStrokeWidth(),
    lists: [a.getFillColors(), a.getStrokeOpacities()],
    type: a.getMobjectTypeClass() === m.VMobject,
  }).toMatchInlineSnapshot(`
    {
      "lists": [
        [
          "#FF0000",
        ],
        [
          1,
        ],
      ],
      "matched": [
        [
          "#FF0000",
          8,
        ],
        [
          "#FF0000",
          8,
        ],
      ],
      "parent": [
        "#00FF00",
        0.5,
        0,
      ],
      "rgbas": [
        [
          1,
          0,
          0,
          0.5,
        ],
      ],
      "scaled": 8,
      "stroke": [
        [
          1,
          1,
          1,
          1,
        ],
      ],
      "style": {
        "fillColor": "#FF0000",
        "fillOpacity": 0.5,
        "strokeColor": "#FFFFFF",
        "strokeOpacity": 1,
        "strokeWidth": 8,
      },
      "type": true,
    }
  `);
});

test("cap style and joint type", async () => {
  await using _run = await videoRun(await pageEngine());
  const line = m.Line(m.LEFT, m.RIGHT, { strokeWidth: 20 }).setCapStyle(m.CapStyleType.ROUND);
  const path = m.VMobject({ jointType: m.LineJointType.BEVEL, capStyle: m.CapStyleType.SQUARE });
  expect([line.capStyle, path.capStyle, path.jointType, m.Square().jointType]).toMatchInlineSnapshot(`
    [
      "ROUND",
      "SQUARE",
      "BEVEL",
      "AUTO",
    ]
  `);
});

test("applyFunction keeps curves near the mapped path, as Manim's VMobject does", async () => {
  await using _run = await videoRun(await pageEngine());
  const line = m.Line([0, 0], [2, 0]);
  line.applyFunction(([x, y]) => [x, y + x * x]);
  expect(line.getPoints().map(round)).toMatchInlineSnapshot(`
    [
      [
        0,
        0,
      ],
      [
        0.667,
        0.004,
      ],
      [
        1.333,
        1.338,
      ],
      [
        2,
        4,
      ],
    ]
  `);
});

test("each test of two equal points has one answer", async () => {
  await using _run = await videoRun(await pageEngine());
  // Far from the origin, a gap of 0.0005 is inside the relative part of the tolerance.
  const far = m.Polygon([100, 0], [101, 0], [101, 1]);
  const points = far.getPoints();
  far.setPoints([...points.slice(0, -1), [100.0005, 0]]);
  expect({ closed: far.isClosed(), subpaths: far.getSubpaths().length, groups: far.getVertexGroups().length }).toEqual({
    closed: true,
    subpaths: 1,
    groups: 1,
  });
  // The tolerance of the object is the one of each of its tests.
  const loose = m.VMobject({ toleranceForPointEquality: 0.1 }).setPointsAsCorners([
    [0.05, 0],
    [1, 0],
    [0, 0],
  ]);
  expect(loose.isClosed()).toBe(true);
  expect(loose.closePath().getNumCurves()).toBe(2);
});

test("the anchors of an object with one point are that point", async () => {
  await using _run = await videoRun(await pageEngine());
  const point = m.VectorizedPoint([1, 2]);
  expect([point.getAnchors(), point.getStartAnchors(), point.getEndAnchors()]).toEqual([[[1, 2]], [[1, 2]], []]);
});
