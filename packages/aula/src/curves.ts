// Cubic Bézier helpers of the mobject modules: SVG path data, a part of a path, and more
// curves on a path (Manim's `insert_n_curves`). Control points come four for each curve, as
// `Mobject.getPoints` gives them.
import type { Point } from "./engine.ts";

/** The control points of SVG path data with `M`, `L`, `H`, `V`, `C`, `S` and `Z` (absolute or
 * relative), four for each curve, in the SVG's own coordinates (y down). */
export function svgPathPoints(d: string): Point[] {
  const tokens = d.match(/[MLHVCSZmlhvcsz]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? [];
  const out: Point[] = [];
  let pen: Point = [0, 0];
  let start: Point = [0, 0];
  let command = "";
  /** The second handle of the last `C` or `S` curve, for `S`. */
  let handle: Point | undefined;
  let i = 0;
  const num = (): number => Number(tokens[i++]);
  const at = (x: number, y: number, relative: boolean): Point => (relative ? [pen[0] + x, pen[1] + y] : [x, y]);
  const line = (to: Point): void => {
    const [dx, dy] = [to[0] - pen[0], to[1] - pen[1]];
    out.push(pen, [pen[0] + dx / 3, pen[1] + dy / 3], [pen[0] + (2 * dx) / 3, pen[1] + (2 * dy) / 3], to);
    pen = to;
  };
  while (i < tokens.length) {
    const t = tokens[i] ?? "";
    if (/[A-Za-z]/.test(t)) {
      command = t;
      i++;
      if (command === "z" || command === "Z") {
        if (Math.hypot(pen[0] - start[0], pen[1] - start[1]) > 1e-9) line(start);
        pen = start;
        handle = undefined;
        continue;
      }
    }
    const relative = command === command.toLowerCase();
    const previous = handle;
    handle = undefined;
    switch (command.toLowerCase()) {
      case "m":
        pen = at(num(), num(), relative);
        start = pen;
        command = relative ? "l" : "L";
        break;
      case "l":
        line(at(num(), num(), relative));
        break;
      case "h":
        line(relative ? [pen[0] + num(), pen[1]] : [num(), pen[1]]);
        break;
      case "v":
        line(relative ? [pen[0], pen[1] + num()] : [pen[0], num()]);
        break;
      case "c": {
        const a = at(num(), num(), relative);
        const b = at(num(), num(), relative);
        const c = at(num(), num(), relative);
        out.push(pen, a, b, c);
        pen = c;
        handle = b;
        continue;
      }
      case "s": {
        // The first handle is the last handle of the curve before, mirrored about the pen.
        const a: Point = previous === undefined ? pen : [2 * pen[0] - previous[0], 2 * pen[1] - previous[1]];
        const b = at(num(), num(), relative);
        const c = at(num(), num(), relative);
        out.push(pen, a, b, c);
        pen = c;
        handle = b;
        continue;
      }
      default:
        i++;
    }
  }
  return out;
}

function lerp(a: Point, b: Point, t: number): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** The part of the cubic `[a, h1, h2, b]` from `t0` to `t1` (de Casteljau). */
export function cubicPart(c: readonly Point[], t0: number, t1: number): Point[] {
  const split = (q: readonly Point[], t: number): [Point[], Point[]] => {
    const z: Point = [0, 0];
    const [p0, p1, p2, p3] = [q[0] ?? z, q[1] ?? z, q[2] ?? z, q[3] ?? z];
    const a = lerp(p0, p1, t);
    const b = lerp(p1, p2, t);
    const d = lerp(p2, p3, t);
    const e = lerp(a, b, t);
    const f = lerp(b, d, t);
    const g = lerp(e, f, t);
    return [
      [p0, a, e, g],
      [g, f, d, p3],
    ];
  };
  const right = split(c, t0)[1];
  return t0 >= 1 ? [...right] : split(right, (t1 - t0) / (1 - t0))[0];
}

/** The part of a path from proportion `a` to `b` of its curves (Manim's
 * `pointwise_become_partial`). */
export function partialPoints(points: readonly Point[], a: number, b: number): Point[] {
  const n = Math.floor(points.length / 4);
  if (n === 0 || b <= a) return [];
  const [lo, hi] = [a * n, b * n];
  const out: Point[] = [];
  for (let i = 0; i < n; i++) {
    if (i + 1 <= lo || i >= hi) continue;
    out.push(...cubicPart(points.slice(4 * i, 4 * i + 4), Math.max(0, lo - i), Math.min(1, hi - i)));
  }
  return out;
}

/** Splits the curves so that the path has `n` more (Manim `insert_n_curves`): the curves are
 * split evenly, each into equal pieces of its parameter. */
export function insertCurves(points: readonly Point[], n: number): Point[] {
  const count = Math.floor(points.length / 4);
  if (count === 0 || n <= 0) return [...points];
  const target = count + n;
  const pieces = Array.from({ length: count }, () => 0);
  for (let k = 0; k < target; k++) {
    const i = Math.floor((k * count) / target);
    pieces[i] = (pieces[i] ?? 0) + 1;
  }
  return pieces.flatMap((sf, i) => {
    const curve = points.slice(4 * i, 4 * i + 4);
    return Array.from({ length: sf }, (_, j) => cubicPart(curve, j / sf, (j + 1) / sf)).flat();
  });
}
