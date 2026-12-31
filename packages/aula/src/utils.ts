// Manim CE's helper functions and constants, for points with two numbers: `bezier`, `paths`,
// `simple_functions`, the 2D part of `space_ops`, and the constants of `constants.py` that
// engine.ts does not have.
import { engine, register } from "./run-engine.ts";
import { type PathFunc, PI, RIGHT, TAU } from "./engine.ts";
import type { Point } from "aula-engine";
import {
  DEFAULT_DOT_RADIUS as ENGINE_DEFAULT_DOT_RADIUS,
  DEFAULT_ARROW_TIP_LENGTH as ENGINE_DEFAULT_ARROW_TIP_LENGTH,
  DEFAULT_STROKE_WIDTH as ENGINE_DEFAULT_STROKE_WIDTH,
  DEFAULT_FONT_SIZE as ENGINE_DEFAULT_FONT_SIZE,
  MED_LARGE_BUFF as ENGINE_MED_LARGE_BUFF,
  MED_SMALL_BUFF as ENGINE_MED_SMALL_BUFF,
  fault,
} from "aula-engine";

// --- constants -------------------------------------------------------------------------

// The defaults that the engine has too (`constants` of the engine).
const constants = {
  DEFAULT_DOT_RADIUS: ENGINE_DEFAULT_DOT_RADIUS,
  DEFAULT_ARROW_TIP_LENGTH: ENGINE_DEFAULT_ARROW_TIP_LENGTH,
  DEFAULT_STROKE_WIDTH: ENGINE_DEFAULT_STROKE_WIDTH,
  DEFAULT_FONT_SIZE: ENGINE_DEFAULT_FONT_SIZE,
  MED_LARGE_BUFF: ENGINE_MED_LARGE_BUFF,
  MED_SMALL_BUFF: ENGINE_MED_SMALL_BUFF,
} as const;

/** The weights and slants of `Text` (Manim's Pango names). The house font has only `NORMAL`
 * and `BOLD`: `Text` takes only those two. */
export const ITALIC = "ITALIC";
export const OBLIQUE = "OBLIQUE";
export const THIN = "THIN";
export const ULTRALIGHT = "ULTRALIGHT";
export const LIGHT = "LIGHT";
export const SEMILIGHT = "SEMILIGHT";
export const BOOK = "BOOK";
export const MEDIUM = "MEDIUM";
export const SEMIBOLD = "SEMIBOLD";
export const ULTRABOLD = "ULTRABOLD";
export const HEAVY = "HEAVY";
export const ULTRAHEAVY = "ULTRAHEAVY";
export const X_AXIS: Point = [1, 0];
export const Y_AXIS: Point = [0, 1];
/** Manim's `START_X` and `START_Y` (Manim CE does not use them either). */
export const START_X = 30;
export const START_Y = 20;
export const DEFAULT_DOT_RADIUS: number = constants.DEFAULT_DOT_RADIUS;
export const DEFAULT_ARROW_TIP_LENGTH: number = constants.DEFAULT_ARROW_TIP_LENGTH;
export const DEFAULT_STROKE_WIDTH: number = constants.DEFAULT_STROKE_WIDTH;
export const DEFAULT_FONT_SIZE: number = constants.DEFAULT_FONT_SIZE;
export const DEFAULT_SMALL_DOT_RADIUS = 0.04;
export const DEFAULT_DASH_LENGTH = 0.05;
export const DEFAULT_MOBJECT_TO_EDGE_BUFFER: number = constants.MED_LARGE_BUFF;
export const DEFAULT_MOBJECT_TO_MOBJECT_BUFFER: number = constants.MED_SMALL_BUFF;
export const DEFAULT_POINTWISE_FUNCTION_RUN_TIME = 3.0;
export const DEFAULT_WAIT_TIME = 1.0;
export const DEFAULT_POINT_DENSITY_2D = 25;
export const DEFAULT_POINT_DENSITY_1D = 10;
export const SCALE_FACTOR_PER_FONT_POINT = 1 / 960;
/** The corner styles of a stroke (Manim `LineJointType`). */
export const LineJointType = { AUTO: "AUTO", ROUND: "ROUND", BEVEL: "BEVEL", MITER: "MITER" } as const;
export type LineJointType = (typeof LineJointType)[keyof typeof LineJointType];
/** The end styles of a stroke (Manim `CapStyleType`). */
export const CapStyleType = { AUTO: "AUTO", ROUND: "ROUND", BUTT: "BUTT", SQUARE: "SQUARE" } as const;
export type CapStyleType = (typeof CapStyleType)[keyof typeof CapStyleType];

// --- simple functions ------------------------------------------------------------------

/** The `x` from `lowerBound` to `upperBound` where `f(x)` is `target`, to `tolerance`, for a
 * monotonic `f`; undefined when the target is not between `f` of the bounds (Manim `None`). */
export function binarySearch(
  f: (x: number) => number,
  target: number,
  lowerBound: number,
  upperBound: number,
  tolerance = 1e-4,
): number | undefined | null {
  return engine().binarySearch(register(f), target, lowerBound, upperBound, tolerance);
}
/** The binomial coefficient: the number of ways to choose `k` of `n`. */
export function choose(n: number, k: number): number {
  return engine().choose(n, k);
}
/** `a`, limited to `minA` … `maxA`. */
export function clip<T extends number | string>(a: T, minA: T, maxA: T): T {
  return a < minA ? minA : a > maxA ? maxA : a;
}
/** The logistic function `1 / (1 + e^-x)`. */
export function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

// --- bezier ----------------------------------------------------------------------------

function lerpPoint(a: Point, b: Point, t: number): Point {
  return engine().lerpPoint(a, b, t);
}

/** The Bézier curve of the control points, as a function of `t` (Manim `bezier`). */
export function bezier(points: readonly Point[]): (t: number) => Point {
  const p = [...points];
  return (t) => engine().curvePoint(p, t);
}

/** The control points of the part of the curve from `a` to `b` (Manim `partial_bezier_points`). */
export function partialBezierPoints(points: readonly Point[], a: number, b: number): Point[] {
  return engine().curvePartial([...points], a, b);
}

/** The control points of the two halves at `t`, one after the other (Manim `split_bezier`). */
export function splitBezier(points: readonly Point[], t: number): Point[] {
  return engine().curveSplit([...points], t);
}

/** The control points of `nDivisions` equal parts of the curve, one after the other (Manim
 * `subdivide_bezier`). */
export function subdivideBezier(points: readonly Point[], nDivisions: number): Point[] {
  return engine()
    .curvesRemap([[...points]], engine().count("subdivideBezier", "nDivisions", nDivisions, 0))
    .flat();
}

/** Splits the curves into `newNumberOfCurves` curves, the earlier curves first (Manim
 * `bezier_remap`). */
export function bezierRemap(bezierTuples: readonly (readonly Point[])[], newNumberOfCurves: number): Point[][] {
  return engine().curvesRemap(
    bezierTuples.map((c) => [...c]),
    newNumberOfCurves,
  );
}

/** `start + (end - start) * alpha`, for numbers or points. */
export function interpolate(start: number, end: number, alpha: number): number;
export function interpolate(start: Point, end: Point, alpha: number): Point;
export function interpolate(start: number | Point, end: number | Point, alpha: number): number | Point {
  if (typeof start === "number" && typeof end === "number") return (1 - alpha) * start + alpha * end;
  if (typeof start !== "number" && typeof end !== "number") return lerpPoint(start, end, alpha);
  return fault("interpolate: give two numbers or two points");
}
/** The integer part and the fraction of `interpolate(start, end, alpha)`; at the end it is
 * `[end - 1, 1]`. */
export function integerInterpolate(start: number, end: number, alpha: number): [number, number] {
  return engine().integerInterpolate(start, end, alpha);
}
/** The middle of two numbers or points. */
export function mid(start: number, end: number): number;
export function mid(start: Point, end: Point): Point;
export function mid(start: number | Point, end: number | Point): number | Point {
  if (typeof start === "number" && typeof end === "number") return (start + end) / 2;
  if (typeof start !== "number" && typeof end !== "number") return lerpPoint(start, end, 0.5);
  return fault("mid: give two numbers or two points");
}
/** The `alpha` that `interpolate(start, end, alpha)` maps to `value`; for points, on each axis. */
export function inverseInterpolate(start: number, end: number, value: number): number;
export function inverseInterpolate(start: Point, end: Point, value: Point): Point;
export function inverseInterpolate(start: number | Point, end: number | Point, value: number | Point): number | Point {
  if (typeof start === "number" && typeof end === "number" && typeof value === "number") {
    return engine().inverseInterpolateNumber(start, end, value);
  }
  if (typeof start !== "number" && typeof end !== "number" && typeof value !== "number") {
    return engine().inverseInterpolatePoint(start, end, value);
  }
  return fault("inverseInterpolate: give three numbers or three points");
}
/** Maps `oldValue` from the range `oldStart` … `oldEnd` to the range `newStart` … `newEnd`. */
export function matchInterpolate(
  newStart: number,
  newEnd: number,
  oldStart: number,
  oldEnd: number,
  oldValue: number,
): number {
  return interpolate(newStart, newEnd, inverseInterpolate(oldStart, oldEnd, oldValue));
}

/** True when the last point is the first point, within Manim's tolerance. */
export function isClosed(points: readonly Point[]): boolean {
  return engine().isClosed([...points]);
}

/** The handles of a smooth cubic spline through the anchors: `[firstHandles, secondHandles]`,
 * one of each for each curve (Manim `get_smooth_cubic_bezier_handle_points`). A closed list of
 * anchors gives a closed spline. The Rust engine owns the spline. */
export function getSmoothCubicBezierHandlePoints(anchors: readonly Point[]): [Point[], Point[]] {
  return engine().smoothHandles([...anchors]);
}

/** The proportions `t` from 0 to 1 where the curve of the control points passes through
 * `point`, rounded to `roundTo` (Manim `proportions_along_bezier_curve_for_point`). */
export function proportionsAlongBezierCurveForPoint(
  point: Point,
  controlPoints: readonly Point[],
  roundTo = 1e-6,
): number[] {
  return Array.from(engine().proportionsAlongBezierCurveForPoint(point, [...controlPoints], roundTo));
}
/** True when the curve of the control points passes through `point`. */
export function pointLiesOnBezier(point: Point, controlPoints: readonly Point[], roundTo = 1e-6): boolean {
  return proportionsAlongBezierCurveForPoint(point, controlPoints, roundTo).length > 0;
}

// --- paths -----------------------------------------------------------------------------

/** Points move on straight lines. */
export function straightPath(): PathFunc {
  return (startPoints, endPoints, alpha) => engine().pathAlongArc(startPoints, endPoints, alpha, 0);
}
/** Points move on arcs of `arcAngle` (counter-clockwise for a positive angle). */
export function pathAlongArc(arcAngle: number): PathFunc {
  return (startPoints, endPoints, alpha) => engine().pathAlongArc(startPoints, endPoints, alpha, arcAngle);
}
/** Points move on half circles, clockwise. */
export function clockwisePath(): PathFunc {
  return pathAlongArc(-PI);
}
/** Points move on half circles, counter-clockwise. */
export function counterclockwisePath(): PathFunc {
  return pathAlongArc(PI);
}

// --- space_ops -------------------------------------------------------------------------

/** `vector` turned by `angle`, counter-clockwise. */
export function rotateVector(vector: Point, angle: number): Point {
  return engine().rotateVectorAbout(vector, angle, [0, 0]);
}
/** A `dim` × `dim` matrix of 1 where `|row - col| < thickness`, else 0. */
export function thickDiagonal(dim: number, thickness = 2): number[][] {
  const side = engine().count("thickDiagonal", "dim", dim, 0);
  engine().product("thickDiagonal", [
    ["dim", side],
    ["dim", side],
  ]);
  return Array.from({ length: side }, (_, r) =>
    Array.from({ length: side }, (_c, c) => (Math.abs(r - c) < thickness ? 1 : 0)),
  );
}
/** The 2 × 2 matrix that turns by `angle`, counter-clockwise. */
export function rotationAboutZ(angle: number): [[number, number], [number, number]] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [
    [c, -s],
    [s, c],
  ];
}
/** The angle of `vector` from the x axis, from -π to π. */
export function angleOfVector(vector: Point): number {
  return Math.atan2(vector[1], vector[0]);
}
/** The angle between two vectors, from 0 to π. */
export function angleBetweenVectors(v1: Point, v2: Point): number {
  const a = normalize(v1);
  const b = normalize(v2);
  return 2 * Math.atan2(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(a[0] + b[0], a[1] + b[1]));
}
/** `vect` with length 1; a zero vector gives `fallBack`, or `[0, 0]`. */
export function normalize(vect: Point, fallBack?: Point | null | undefined): Point {
  const n = Math.hypot(vect[0], vect[1]);
  return n > 0 ? [vect[0] / n, vect[1] / n] : (fallBack ?? [0, 0]);
}
/** `n` vectors, `startVect` turned by each multiple of `TAU / n`. */
export function compassDirections(n = 4, startVect: Point = RIGHT): Point[] {
  const count = engine().count("compassDirections", "n", n, 0);
  return Array.from({ length: count }, (_, k) => rotateVector(startVect, (k * TAU) / n));
}
/** The vertices of a regular `n`-gon and its start angle: `[vertices, startAngle]`. The start
 * angle is 0 for an even `n` and `TAU / 4` for an odd `n` by default. */
export function regularVertices(
  n: number,
  opts: { radius?: number | null | undefined; startAngle?: number | null | undefined } = {},
): [Point[], number] {
  const { radius: radiusValue, startAngle: startAngleValue } = opts;
  const radius = radiusValue ?? 1;
  const startAngle = startAngleValue ?? (n % 2 === 0 ? 0 : TAU / 4);
  const count = engine().count("regularVertices", "n", n, 0);
  return [compassDirections(count, rotateVector([radius, 0], startAngle)), startAngle];
}
/** A complex number: `[re, im]`. */
export type Complex = readonly [number, number];
/** The point of a complex number. */
export function complexToR3(complexNum: Complex): Point {
  return [complexNum[0], complexNum[1]];
}
/** The complex number of a point. */
export function R3ToComplex(point: Point): Complex {
  return [point[0], point[1]];
}
/** A function of points from a function of complex numbers. */
export function complexFuncToR3Func(complexFunc: (z: Complex) => Complex): (p: Point) => Point {
  return (p) => complexToR3(complexFunc(R3ToComplex(p)));
}
/** The mean of the points. */
export function centerOfMass(points: readonly Point[]): Point {
  const n = points.length;
  return [points.reduce((s, p) => s + p[0], 0) / n, points.reduce((s, p) => s + p[1], 0) / n];
}
export function midpoint(point1: Point, point2: Point): Point {
  return centerOfMass([point1, point2]);
}
/** For each `i`, the point where the line through `p0s[i]` along `v0s[i]` meets the line through
 * `p1s[i]` along `v1s[i]`. */
export function findIntersection(
  p0s: readonly Point[],
  v0s: readonly Point[],
  p1s: readonly Point[],
  v1s: readonly Point[],
  threshold = 1e-5,
): Point[] {
  return engine().findIntersection([...p0s], [...v0s], [...p1s], [...v1s], threshold);
}
/** The point where the lines through `line1` and `line2` (each two points) meet. Parallel lines
 * are an error. */
export function lineIntersection(line1: readonly [Point, Point], line2: readonly [Point, Point]): Point {
  return (
    engine().lineIntersection([...line1], [...line2]) ??
    fault("lineIntersection: the lines are parallel, there is no unique intersection point")
  );
}
/** How many times the closed polygon of `points` goes around the origin, counter-clockwise. */
export function getWindingNumber(points: readonly Point[]): number {
  return engine().windingNumber([...points]);
}
/** The trapezoid sum of the points (Manim `shoelace`): positive for a clockwise path. */
export function shoelace(xY: readonly Point[]): number {
  return engine().shoelace([...xY]);
}
/** `"CW"` or `"CCW"`: the direction of the path of the points. */
export function shoelaceDirection(xY: readonly Point[]): "CW" | "CCW" {
  return shoelace(xY) > 0 ? "CW" : "CCW";
}
/** The z of the cross product of two vectors: `a.x * b.y - a.y * b.x`. */
export function cross2d(a: Point, b: Point): number {
  return a[0] * b[1] - b[0] * a[1];
}
/** Two points on the perpendicular bisector of the two points of `line`. */
export function perpendicularBisector(line: readonly [Point, Point]): [Point, Point] {
  const [p1, p2] = line;
  return engine().perpendicularBisector([p1, p2]);
}
