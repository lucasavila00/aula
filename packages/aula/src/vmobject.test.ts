// Manim CE's VMobject in m (#181): m.VMobject(), the path methods, the curve measures, the
// style methods, cap and joint styles, and applyFunction with Manim's handle scaling.
import { expect, test } from "vitest";

import { m } from "./index.ts";

const round = (p: readonly number[]) => p.map((x) => Number(x.toFixed(3)));

test("a path from startNewPath, addLineTo, addQuadraticBezierCurveTo and closePath", () => {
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
  }).toMatchInlineSnapshot();
  expect(() => m.VMobject().addLineTo([1, 1])).toThrow("call startNewPath(point) first");
  expect(() => m.VMobject({ nPointsPerCubicCurve: 3 })).toThrow("nPointsPerCubicCurve must be 4");
});

test("corners, smooth and jagged anchors, subpaths and smooth curves", () => {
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
  }).toMatchInlineSnapshot();
});

test("curve measures: lengths, functions, anchors, subcurve and direction", () => {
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
  }).toMatchInlineSnapshot();
});

test("insertNCurves, resizePoints, appendVectorizedMobject and scaleHandleToAnchorDistances", () => {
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
  }).toMatchInlineSnapshot();
});

test("style: setStyle, getStyle, matchStyle, rgbas, family flags and scaleStroke", () => {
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
    parent: [parent.getFillColor(), parent.getFillOpacity(), parent[0]?.getFillOpacity()],
    scaled: scaled.getStrokeWidth(),
    lists: [a.getFillColors(), a.getStrokeOpacities()],
    type: a.getMobjectTypeClass() === m.VMobject,
  }).toMatchInlineSnapshot();
});

test("cap style and joint type", () => {
  const line = m.Line(m.LEFT, m.RIGHT, { strokeWidth: 20 }).setCapStyle(m.CapStyleType.ROUND);
  const path = m.VMobject({ jointType: m.LineJointType.BEVEL, capStyle: m.CapStyleType.SQUARE });
  expect([line.capStyle, path.capStyle, path.jointType, m.Square().jointType]).toMatchInlineSnapshot();
});

test("applyFunction keeps curves near the mapped path, as Manim's VMobject does", () => {
  const line = m.Line([0, 0], [2, 0]);
  line.applyFunction(([x, y]) => [x, y + x * x]);
  expect(line.getPoints().map(round)).toMatchInlineSnapshot();
});
