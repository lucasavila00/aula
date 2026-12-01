// Manim CE's helper functions and constants, for points with two numbers: `bezier`, `paths`,
// `simple_functions`, the 2D part of `space_ops`, and the constants of `constants.py` that
// engine.ts does not have.
import { PI, RIGHT, TAU, type Point } from "./engine.ts";
import { fault } from "./errors.ts";

// --- constants -------------------------------------------------------------------------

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
export const DEFAULT_DOT_RADIUS = 0.08;
export const DEFAULT_SMALL_DOT_RADIUS = 0.04;
export const DEFAULT_DASH_LENGTH = 0.05;
export const DEFAULT_ARROW_TIP_LENGTH = 0.35;
// Numbers, not MED_LARGE_BUFF and MED_SMALL_BUFF: engine.ts imports this module, so its top
// level reads nothing of engine.ts.
export const DEFAULT_MOBJECT_TO_EDGE_BUFFER = 0.5;
export const DEFAULT_MOBJECT_TO_MOBJECT_BUFFER = 0.25;
export const DEFAULT_POINTWISE_FUNCTION_RUN_TIME = 3.0;
export const DEFAULT_WAIT_TIME = 1.0;
export const DEFAULT_POINT_DENSITY_2D = 25;
export const DEFAULT_POINT_DENSITY_1D = 10;
export const DEFAULT_STROKE_WIDTH = 4;
export const DEFAULT_FONT_SIZE = 48;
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
): number | undefined {
  let lh = lowerBound;
  let rh = upperBound;
  let mh = (lh + rh) / 2;
  while (Math.abs(rh - lh) > tolerance) {
    mh = (lh + rh) / 2;
    const lx = f(lh);
    const mx = f(mh);
    const rx = f(rh);
    if (lx === target) return lh;
    if (rx === target) return rh;
    if (lx <= target && target <= rx) {
      if (mx > target) rh = mh;
      else lh = mh;
    } else if (lx > target && target > rx) {
      [lh, rh] = [rh, lh];
    } else return undefined;
  }
  return mh;
}
/** The binomial coefficient: the number of ways to choose `k` of `n`. */
export function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= Math.min(k, n - k); i++) r = (r * (n - i + 1)) / i;
  return Math.round(r);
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
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
}

/** The Bézier curve of the control points, as a function of `t` (Manim `bezier`). */
export function bezier(points: readonly Point[]): (t: number) => Point {
  const p = [...points];
  return (t) => {
    const b = [...p];
    for (let i = b.length - 1; i > 0; i--) {
      for (let j = 0; j < i; j++) b[j] = lerpPoint(b[j] ?? [0, 0], b[j + 1] ?? [0, 0], t);
    }
    return b[0] ?? fault("bezier: give one or more control points");
  };
}

/** The control points of the part of the curve from `a` to `b` (Manim `partial_bezier_points`). */
export function partialBezierPoints(points: readonly Point[], a: number, b: number): Point[] {
  const last = points.at(-1);
  const first = points[0];
  if (a === 1 && last !== undefined) return points.map(() => last);
  if (b === 0 && first !== undefined) return points.map(() => first);
  const arr = [...points];
  const n = arr.length;
  if (a !== 0) {
    for (let i = 1; i < n; i++) {
      for (let j = 0; j < n - i; j++) arr[j] = lerpPoint(arr[j] ?? [0, 0], arr[j + 1] ?? [0, 0], a);
    }
  }
  if (b !== 1) {
    const mu = (1 - b) / (1 - a);
    for (let i = 1; i < n; i++) {
      for (let j = n - 1; j >= i; j--) arr[j] = lerpPoint(arr[j] ?? [0, 0], arr[j - 1] ?? [0, 0], mu);
    }
  }
  return arr;
}

/** The control points of the two halves at `t`, one after the other (Manim `split_bezier`). */
export function splitBezier(points: readonly Point[], t: number): Point[] {
  const n = points.length;
  const right = [...points];
  const left: Point[] = [points[0] ?? fault("splitBezier: give one or more control points")];
  for (let i = 1; i < n; i++) {
    for (let j = 0; j < n - i; j++) right[j] = lerpPoint(right[j] ?? [0, 0], right[j + 1] ?? [0, 0], t);
    left.push(right[0] ?? [0, 0]);
  }
  return [...left, ...right];
}

/** The control points of `nDivisions` equal parts of the curve, one after the other (Manim
 * `subdivide_bezier`). */
export function subdivideBezier(points: readonly Point[], nDivisions: number): Point[] {
  if (nDivisions === 1) return [...points];
  const out: Point[][] = [];
  let rest = [...points];
  for (let k = nDivisions; k > 1; k--) {
    const halves = splitBezier(rest, 1 / k);
    out.push(halves.slice(0, points.length));
    rest = halves.slice(points.length);
  }
  out.push(rest);
  return out.flat();
}

/** Splits the curves into `newNumberOfCurves` curves, the earlier curves first (Manim
 * `bezier_remap`). */
export function bezierRemap(bezierTuples: readonly (readonly Point[])[], newNumberOfCurves: number): Point[][] {
  const current = bezierTuples.length;
  const factors = Array.from({ length: current }, () => 0);
  for (let i = 0; i < newNumberOfCurves; i++) {
    const at = Math.floor((i * current) / newNumberOfCurves);
    factors[at] = (factors[at] ?? 0) + 1;
  }
  return bezierTuples.flatMap((curve, i) => {
    const sf = factors[i] ?? 0;
    if (sf === 0) return [];
    const pieces = subdivideBezier(curve, sf);
    return Array.from({ length: sf }, (_, k) => pieces.slice(k * curve.length, (k + 1) * curve.length));
  });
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
  if (alpha >= 1) return [Math.trunc(end - 1), 1];
  if (alpha <= 0) return [Math.trunc(start), 0];
  const value = Math.trunc(interpolate(start, end, alpha));
  const residue = ((((end - start) * alpha) % 1) + 1) % 1;
  return [value, residue];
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
    return (value - start) / (end - start);
  }
  if (typeof start !== "number" && typeof end !== "number" && typeof value !== "number") {
    return [(value[0] - start[0]) / (end[0] - start[0]), (value[1] - start[1]) / (end[1] - start[1])];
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
  const start = points[0];
  const end = points.at(-1);
  if (start === undefined || end === undefined) return false;
  return [0, 1].every((i) => Math.abs((end[i] ?? 0) - (start[i] ?? 0)) <= 1e-8 + 1e-5 * Math.abs(start[i] ?? 0));
}

function add(p: Point, q: Point): Point {
  return [p[0] + q[0], p[1] + q[1]];
}
function scale(p: Point, k: number): Point {
  return [p[0] * k, p[1] * k];
}

/** The handles of a smooth cubic spline through the anchors: `[firstHandles, secondHandles]`,
 * one of each for each curve (Manim `get_smooth_cubic_bezier_handle_points`). A closed list of
 * anchors gives a closed spline. */
export function getSmoothCubicBezierHandlePoints(anchors: readonly Point[]): [Point[], Point[]] {
  const n = anchors.length - 1;
  const first = anchors[0];
  const second = anchors[1];
  if (first === undefined || n === 0) return [[], []];
  if (second === undefined || n === 1) {
    const b = second ?? first;
    return [[lerpPoint(first, b, 1 / 3)], [lerpPoint(first, b, 2 / 3)]];
  }
  const at = (i: number): Point => anchors[i] ?? first;
  const cp: number[] = [0.5];
  if (isClosed(anchors)) {
    cp[0] = 1 / 3;
    const up: number[] = [1 / 3];
    for (let i = 1; i < n - 1; i++) {
      cp[i] = 1 / (4 - (cp[i - 1] ?? 0));
      up[i] = -(cp[i] ?? 0) * (up[i - 1] ?? 0);
    }
    const cpLast = 1 / (3 - (cp[n - 2] ?? 0));
    const upLast = cpLast * (1 - (up[n - 2] ?? 0));
    const q: number[] = [];
    q[n - 1] = upLast;
    for (let i = n - 2; i >= 0; i--) q[i] = (up[i] ?? 0) - (cp[i] ?? 0) * (q[i + 1] ?? 0);
    const aux = Array.from({ length: n }, (_, i) => add(scale(at(i), 4), scale(at(i + 1), 2)));
    const dp: Point[] = [scale(aux[0] ?? first, 1 / 3)];
    for (let i = 1; i < n - 1; i++) dp[i] = scale(add(aux[i] ?? first, scale(dp[i - 1] ?? first, -1)), cp[i] ?? 0);
    dp[n - 1] = scale(add(aux[n - 1] ?? first, scale(dp[n - 2] ?? first, -1)), cpLast);
    const y = [...dp];
    for (let i = n - 2; i >= 0; i--) y[i] = add(dp[i] ?? first, scale(y[i + 1] ?? first, -(cp[i] ?? 0)));
    const k = 1 / (1 + (q[0] ?? 0) + (q[n - 1] ?? 0));
    const ends = add(y[0] ?? first, y[n - 1] ?? first);
    const h1 = y.map((yi, i) => add(yi, scale(ends, -k * (q[i] ?? 0))));
    const h2 = h1.map((_, i) => add(scale(at(i + 1), 2), scale(h1[i + 1 === n ? 0 : i + 1] ?? first, -1)));
    return [h1, h2];
  }
  for (let i = 1; i < n - 1; i++) cp[i] = 1 / (4 - (cp[i - 1] ?? 0));
  const dp: Point[] = [add(scale(at(0), 0.5), at(1))];
  for (let i = 1; i < n - 1; i++) {
    const aux = add(scale(at(i), 4), scale(at(i + 1), 2));
    dp[i] = scale(add(aux, scale(dp[i - 1] ?? first, -1)), cp[i] ?? 0);
  }
  dp[n - 1] = scale(
    add(add(scale(at(n - 1), 8), at(n)), scale(dp[n - 2] ?? first, -2)),
    1 / (7 - 2 * (cp[n - 2] ?? 0)),
  );
  const h1 = [...dp];
  for (let i = n - 2; i >= 0; i--) h1[i] = add(dp[i] ?? first, scale(h1[i + 1] ?? first, -(cp[i] ?? 0)));
  const h2 = h1.map((_, i) =>
    i === n - 1 ? scale(add(at(n), h1[n - 1] ?? first), 0.5) : add(scale(at(i + 1), 2), scale(h1[i + 1] ?? first, -1)),
  );
  return [h1, h2];
}

/** The real roots of the polynomial with coefficients `c` (lowest power first), by the
 * Durand-Kerner method. */
function realRoots(c: readonly number[]): number[] {
  let coeffs = [...c];
  while (coeffs.length > 1 && coeffs.at(-1) === 0) coeffs = coeffs.slice(0, -1);
  const degree = coeffs.length - 1;
  if (degree < 1) return [];
  const lead = coeffs[degree] ?? 1;
  const monic = coeffs.map((x) => x / lead);
  type Z = [number, number];
  const mulZ = (a: Z, b: Z): Z => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
  const divZ = (a: Z, b: Z): Z => {
    const d = b[0] * b[0] + b[1] * b[1];
    return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
  };
  const evalZ = (z: Z): Z => {
    let r: Z = [1, 0];
    for (let i = degree - 1; i >= 0; i--) r = [mulZ(r, z)[0] + (monic[i] ?? 0), mulZ(r, z)[1]];
    return r;
  };
  let roots: Z[] = Array.from({ length: degree }, (_, i) => {
    const p: Z = [0.4, 0.9];
    let z: Z = [1, 0];
    for (let k = 0; k < i; k++) z = mulZ(z, p);
    return z;
  });
  for (let iter = 0; iter < 500; iter++) {
    roots = roots.map((r, i) => {
      let d: Z = [1, 0];
      roots.forEach((s, j) => {
        if (j !== i) d = mulZ(d, [r[0] - s[0], r[1] - s[1]]);
      });
      const step = divZ(evalZ(r), d);
      return [r[0] - step[0], r[1] - step[1]];
    });
  }
  return roots.filter((r) => Math.abs(r[1]) < 1e-7).map((r) => r[0]);
}

/** The proportions `t` from 0 to 1 where the curve of the control points passes through
 * `point`, rounded to `roundTo` (Manim `proportions_along_bezier_curve_for_point`). */
export function proportionsAlongBezierCurveForPoint(
  point: Point,
  controlPoints: readonly Point[],
  roundTo = 1e-6,
): number[] {
  const n = controlPoints.length - 1;
  const digits = Math.round(Math.log10(1 / roundTo));
  const rounded = (x: number): number => Math.round(x * 10 ** digits) / 10 ** digits;
  const perAxis: number[][] = [];
  for (const dim of [0, 1] as const) {
    const coords = controlPoints.map((p) => p[dim]);
    // The power basis: the coefficient of t^k is sum_i choose(n, k) choose(k, i) (-1)^(k - i) P_i.
    const terms = Array.from({ length: n + 1 }, (_, k) => {
      let sum = 0;
      for (let i = 0; i <= k; i++) sum += choose(k, i) * (-1) ** (k - i) * (coords[i] ?? 0);
      return choose(n, k) * sum;
    });
    terms[0] = (terms[0] ?? 0) - point[dim];
    if (terms.every((x) => x === 0)) continue;
    perAxis.push(realRoots(terms).map(rounded));
  }
  const [firstAxis = [], ...others] = perAxis;
  const common = [...new Set(firstAxis)].filter((r) => others.every((a) => a.includes(r)));
  return common.filter((r) => r >= 0 && r <= 1).toSorted((a, b) => a - b);
}
/** True when the curve of the control points passes through `point`. */
export function pointLiesOnBezier(point: Point, controlPoints: readonly Point[], roundTo = 1e-6): boolean {
  return proportionsAlongBezierCurveForPoint(point, controlPoints, roundTo).length > 0;
}

// --- paths -----------------------------------------------------------------------------

/** How points move from `startPoints` to `endPoints` at `alpha` (Manim's path functions). */
export type PathFunc = (startPoints: readonly Point[], endPoints: readonly Point[], alpha: number) => Point[];

/** Points move on straight lines. */
export function straightPath(): PathFunc {
  return (startPoints, endPoints, alpha) => startPoints.map((p, i) => lerpPoint(p, endPoints[i] ?? p, alpha));
}
/** Points move on arcs of `arcAngle` (counter-clockwise for a positive angle). */
export function pathAlongArc(arcAngle: number): PathFunc {
  if (Math.abs(arcAngle) < 0.01) return straightPath();
  return (startPoints, endPoints, alpha) =>
    startPoints.map((p, i) => {
      const q = endPoints[i] ?? p;
      const v: Point = [q[0] - p[0], q[1] - p[1]];
      let center: Point = [p[0] + v[0] / 2, p[1] + v[1] / 2];
      if (arcAngle !== PI) {
        const k = 1 / Math.tan(arcAngle / 2);
        center = [center[0] - (v[1] / 2) * k, center[1] + (v[0] / 2) * k];
      }
      return rotateVectorAbout(p, alpha * arcAngle, center);
    });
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

function rotateVectorAbout(p: Point, angle: number, center: Point): Point {
  const [x, y] = [p[0] - center[0], p[1] - center[1]];
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [center[0] + c * x - s * y, center[1] + s * x + c * y];
}

/** `vector` turned by `angle`, counter-clockwise. */
export function rotateVector(vector: Point, angle: number): Point {
  return rotateVectorAbout(vector, angle, [0, 0]);
}
/** A `dim` × `dim` matrix of 1 where `|row - col| < thickness`, else 0. */
export function thickDiagonal(dim: number, thickness = 2): number[][] {
  return Array.from({ length: dim }, (_, r) =>
    Array.from({ length: dim }, (_c, c) => (Math.abs(r - c) < thickness ? 1 : 0)),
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
export function normalize(vect: Point, fallBack?: Point): Point {
  const n = Math.hypot(vect[0], vect[1]);
  return n > 0 ? [vect[0] / n, vect[1] / n] : (fallBack ?? [0, 0]);
}
/** `n` vectors, `startVect` turned by each multiple of `TAU / n`. */
export function compassDirections(n = 4, startVect: Point = RIGHT): Point[] {
  return Array.from({ length: n }, (_, k) => rotateVector(startVect, (k * TAU) / n));
}
/** The vertices of a regular `n`-gon and its start angle: `[vertices, startAngle]`. The start
 * angle is 0 for an even `n` and `TAU / 4` for an odd `n` by default. */
export function regularVertices(n: number, opts: { radius?: number; startAngle?: number } = {}): [Point[], number] {
  const { radius = 1, startAngle = n % 2 === 0 ? 0 : TAU / 4 } = opts;
  return [compassDirections(n, rotateVector([radius, 0], startAngle)), startAngle];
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
  return p0s.map((p0, i) => {
    const v0 = v0s[i] ?? [0, 0];
    const p1 = p1s[i] ?? p0;
    const v1 = v1s[i] ?? [0, 0];
    const c = cross2d(v0, v1);
    const normal: Point = [v1[1] * c, -v1[0] * c];
    const denom = Math.max(v0[0] * normal[0] + v0[1] * normal[1], threshold);
    const t = ((p1[0] - p0[0]) * normal[0] + (p1[1] - p0[1]) * normal[1]) / denom;
    return [p0[0] + t * v0[0], p0[1] + t * v0[1]];
  });
}
/** The point where the lines through `line1` and `line2` (each two points) meet. Parallel lines
 * are an error. */
export function lineIntersection(line1: readonly [Point, Point], line2: readonly [Point, Point]): Point {
  const [[x1, y1], [x2, y2]] = line1;
  const [[x3, y3], [x4, y4]] = line2;
  const a: [number, number, number] = [y1 - y2, x2 - x1, x1 * y2 - x2 * y1];
  const b: [number, number, number] = [y3 - y4, x4 - x3, x3 * y4 - x4 * y3];
  const x = a[1] * b[2] - a[2] * b[1];
  const y = a[2] * b[0] - a[0] * b[2];
  const z = a[0] * b[1] - a[1] * b[0];
  if (z === 0) return fault("lineIntersection: the lines are parallel, there is no unique intersection point");
  return [x / z, y / z];
}
/** How many times the closed polygon of `points` goes around the origin, counter-clockwise. */
export function getWindingNumber(points: readonly Point[]): number {
  let total = 0;
  points.forEach((p1, i) => {
    const p2 = points[(i + 1) % points.length] ?? p1;
    const d = angleOfVector(p2) - angleOfVector(p1);
    total += ((((d + PI) % TAU) + TAU) % TAU) - PI;
  });
  return total / TAU;
}
/** The trapezoid sum of the points (Manim `shoelace`): positive for a clockwise path. */
export function shoelace(xY: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i + 1 < xY.length; i++) {
    const [x0, y0] = xY[i] ?? [0, 0];
    const [x1, y1] = xY[i + 1] ?? [0, 0];
    sum += ((x1 - x0) * (y0 + y1)) / 2;
  }
  return sum;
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
  const d: Point = [p1[1] - p2[1], -(p1[0] - p2[0])];
  const m = midpoint(p1, p2);
  return [
    [m[0] + d[0], m[1] + d[1]],
    [m[0] - d[0], m[1] - d[1]],
  ];
}
