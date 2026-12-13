// Cubic Bézier helpers of the mobject modules: SVG path data, a part of a path, and more
// curves on a path (Manim's `insert_n_curves`). Control points come four for each curve, as
// `Mobject.getPoints` gives them. Curve insert and the cubic split live in the Rust engine.
import type { Point } from "./generated/interfaces/aula-engine-types.js";
import { engine } from "./load.ts";

/** The control points of SVG path data with `M`, `L`, `H`, `V`, `C`, `S` and `Z` (absolute or
 * relative), four for each curve, in the SVG's own coordinates (y down). */
export function svgPathPoints(d: string): Point[] {
  const tokens = d.match(/[MLHVCSZmlhvcsz]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? [];
  const out: Point[] = [];
  let pen: Point = [0, 0];
  let start: Point = [0, 0];
  let command = "";
  /** The second handle of the last `C` or `S` curve, for `S`. */
  let handle: Point | undefined | null;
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
        const a: Point = previous == null ? pen : [2 * pen[0] - previous[0], 2 * pen[1] - previous[1]];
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

/** The part of a path from proportion `a` to `b` of its curves (Manim's
 * `pointwise_become_partial`). Uses the engine's one cubic split. */
export function partialPoints(points: readonly Point[], a: number, b: number): Point[] {
  const n = Math.floor(points.length / 4);
  if (n === 0 || b <= a) return [];
  const [lo, hi] = [a * n, b * n];
  const out: Point[] = [];
  for (let i = 0; i < n; i++) {
    if (i + 1 <= lo || i >= hi) continue;
    out.push(...engine.cubicPartial(points.slice(4 * i, 4 * i + 4), Math.max(0, lo - i), Math.min(1, hi - i)));
  }
  return out;
}

/** Splits the curves so that the path has `n` more (Manim `insert_n_curves`): the curves are
 * split evenly, each into equal pieces of its parameter. The Rust engine owns the insert. */
export function insertCurves(points: readonly Point[], n: number): Point[] {
  const count = Math.floor(points.length / 4);
  if (count === 0 || n <= 0) return [...points];
  return engine.insertCurves([...points], n);
}
