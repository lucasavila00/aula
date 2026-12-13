// Manim CE's point clouds: PMobject, Mobject1D, Mobject2D, PGroup, PointCloudDot and Point.
// Each point is a small filled square, `strokeWidth` pixels of the frame wide. The frame draws
// it as Manim's camera draws a point: a block of whole pixels (the engine's `point-squares`).
// The points of one colour run are the subpaths of one node, so a cloud of thousands of
// points is a few nodes. The points and their colours are read back from
// the nodes, so every Mobject method and animation keeps them right.
import {
  BLACK,
  FRAME_WIDTH,
  ORIGIN,
  PIXEL_WIDTH,
  PURE_YELLOW,
  TAU,
  WHITE,
  ink,
  Mobject,
  add,
  mul,
  norm,
  raw,
  sub,
  wrong,
  wrap,
} from "./engine.ts";
import type { Color, Point as EnginePoint } from "./generated/interfaces/aula-engine-types.js";
import { type ParsableManimColor, colorGradient, colorToRgba, rgbaToColor } from "./colors.ts";
import { engine } from "./load.ts";
import type { Mobject as RawMobject } from "./generated/interfaces/aula-engine-engine.js";

/** A point: `[x, y]`. `m.Point(location)` is also Manim's one-point cloud. */
export type Point = EnginePoint;

/** `[r, g, b, a]`, each from 0 to 1. */
type Rgba = [number, number, number, number];

/** Frame units of one pixel of the frame. */
const PIXEL = FRAME_WIDTH / PIXEL_WIDTH;

/** The points of a node of squares (the centres of its square subpaths), and their side. */
function squareCentres(node: Mobject): { points: Point[]; side: number } {
  const p = node.getPoints();
  const points: Point[] = [];
  let side = 0;
  for (let i = 0; i + 15 < p.length; i += 16) {
    const a = p[i] ?? ORIGIN;
    const c = p[i + 8] ?? ORIGIN;
    points.push([(a[0] + c[0]) / 2, (a[1] + c[1]) / 2]);
    side = norm(sub(p[i + 4] ?? a, a));
  }
  return { points, side };
}

function sameRgba(a: Rgba, b: Rgba): boolean {
  return a.every((v, i) => Math.abs(v - (b[i] ?? 0)) < 1e-9);
}

function lerpRgba(a: Rgba, b: Rgba, t: number): Rgba {
  const at = (i: 0 | 1 | 2 | 3): number => a[i] + (b[i] - a[i]) * t;
  return [at(0), at(1), at(2), at(3)];
}

/** NumPy's `arange(start, stop, step)`. */
function arange(start: number, stop: number, step: number): number[] {
  const n = Math.max(0, Math.ceil((stop - start) / step));
  return Array.from({ length: n }, (_, i) => start + i * step);
}

/** A cloud of points: Manim's `PMobject`. Its submobjects are the colour runs of its own
 * points (the nodes of the squares), then the clouds that `add` gives it. */
export class PMobjectMobject extends Mobject {
  #strokeWidth = 4;
  /** The colour of new points (Manim `color`). */
  color: Color = ink();

  override copy(): PMobjectMobject {
    return this.copyCloud(new PMobjectMobject(raw(this).copy()));
  }
  /** Gives `to`, a copy of the node, the settings of this cloud. */
  protected copyCloud<T extends PMobjectMobject>(to: T): T {
    to.#strokeWidth = this.#strokeWidth;
    to.color = this.color;
    return to;
  }

  /** The own points, in order. */
  #points(): Point[] {
    return this.#runs().flatMap((r) => squareCentres(r).points);
  }
  /** The own colour of each own point. */
  #rgbas(): Rgba[] {
    return this.#runs().flatMap((r) => {
      const rgba = colorToRgba(r.getFillColor(), r.getFillOpacity());
      return squareCentres(r).points.map(() => rgba);
    });
  }
  /** The nodes of the own points: the submobjects with points and no submobjects. */
  #runs(): Mobject[] {
    return this.submobjects.filter((s) => s.submobjects.length === 0 && s.hasPoints());
  }
  /** Draws the own points again: one node for each run of one colour, before the sub-clouds. */
  #draw(points: readonly Point[], rgbas: readonly Rgba[]): this {
    const others = this.submobjects.filter((s) => !this.#runs().includes(s));
    this.remove(...this.submobjects);
    const side = this.#strokeWidth * PIXEL;
    let start = 0;
    for (let i = 1; i <= points.length; i++) {
      const a = rgbas[start] ?? [1, 1, 1, 1];
      if (i < points.length && sameRgba(a, rgbas[i] ?? a)) continue;
      const run = wrap(engine.pointSquares(points.slice(start, i), side));
      run.setFill(rgbaToColor(a), { opacity: a[3] }).setStroke({ width: 0 });
      this.add(run);
      start = i;
    }
    return this.add(...others);
  }

  /** Removes the own points (Manim `reset_points`). */
  override resetPoints(): this {
    return this.#draw([], []);
  }
  /** The names of the arrays of a point cloud (Manim `get_array_attrs`). */
  override getArrayAttrs(): string[] {
    return ["points", "rgbas"];
  }
  /** Adds points, in `color` with opacity `alpha`, or one `[r, g, b, a]` each (Manim `add_points`). */
  addPoints(
    points: readonly Point[],
    opts: {
      rgbas?: readonly (readonly number[])[] | null | undefined;
      color?: ParsableManimColor | null | undefined;
      alpha?: number | null | undefined;
    } = {},
  ): this {
    const { rgbas, color, alpha: alphaValue = 1 } = opts;
    const alpha = alphaValue ?? 1;
    if (rgbas != null && rgbas.length !== points.length) {
      wrong("addPoints", "points and rgbas must have the same length");
    }
    const rgba = colorToRgba(color ?? this.color, alpha);
    const added =
      rgbas == null ? points.map(() => rgba) : rgbas.map((c) => [c[0] ?? 0, c[1] ?? 0, c[2] ?? 0, c[3] ?? 1] as Rgba);
    return this.#draw([...this.#points(), ...points], [...this.#rgbas(), ...added]);
  }
  /** Gives every point `color` (Manim `set_color`); with `family` (true) also the sub-clouds. */
  override setColor(
    color: ParsableManimColor = PURE_YELLOW,
    opts: { alpha?: number | null | undefined; family?: boolean | null | undefined } = {},
  ): this {
    const { alpha: alphaValue = 1, family: familyValue = true } = opts;
    const alpha = alphaValue ?? 1;
    const family = familyValue ?? true;
    const rgba = colorToRgba(color, alpha);
    for (const cloud of family ? clouds(this) : [this]) {
      cloud.#draw(
        cloud.#points(),
        cloud.#points().map(() => rgba),
      );
      cloud.color = rgbaToColor(rgba);
    }
    return this;
  }
  /** The size of a point, in pixels of the 854×480 frame. */
  override getStrokeWidth(): number {
    return this.#strokeWidth;
  }
  /** Sets the size of the points (Manim `set_stroke_width`); with `family` (true) also of the
   * sub-clouds. */
  setStrokeWidth(width: number, family = true): this {
    for (const cloud of family ? clouds(this) : [this]) {
      cloud.#strokeWidth = width;
      cloud.#draw(cloud.#points(), cloud.#rgbas());
    }
    return this;
  }
  /** Spreads `colors` over the points in order (Manim `set_color_by_gradient`). */
  override setColorByGradient(...colors: ParsableManimColor[]): this {
    const points = this.#points();
    return this.#draw(
      points,
      colorGradient(colors, points.length).map((c) => colorToRgba(c)),
    );
  }
  /** Colours the points from `innerColor` at `center` to `outerColor` at `radius` (Manim
   * `set_colors_by_radial_gradient`). */
  override setColorsByRadialGradient(
    opts: {
      center?: Point | null | undefined;
      radius?: number | null | undefined;
      innerColor?: ParsableManimColor | null | undefined;
      outerColor?: ParsableManimColor | null | undefined;
    } = {},
  ): this {
    const {
      center: centerValue = this.getCenter(),
      radius: radiusValue = 1,
      innerColor: innerColorValue = WHITE,
      outerColor: outerColorValue = BLACK,
    } = opts;
    const center = centerValue ?? this.getCenter();
    const radius = radiusValue ?? 1;
    const innerColor = innerColorValue ?? WHITE;
    const outerColor = outerColorValue ?? BLACK;
    const [a, b] = [colorToRgba(innerColor), colorToRgba(outerColor)];
    for (const cloud of clouds(this)) {
      const points = cloud.#points();
      cloud.#draw(
        points,
        points.map((p) => lerpRgba(a, b, norm(sub(p, center)) / radius)),
      );
    }
    return this;
  }
  /** Takes the colours of the points of `mobject`, in order (Manim `match_colors`). */
  matchColors(mobject: Mobject): this {
    const other = mobject instanceof PMobjectMobject ? mobject.#rgbas() : [];
    const points = this.#points();
    return this.#draw(
      points,
      points.map((_, i) => other[Math.min(i, other.length - 1)] ?? colorToRgba(this.color)),
    );
  }
  /** Removes the points where `condition` is true (Manim `filter_out`). */
  filterOut(condition: (p: Point) => boolean): this {
    for (const cloud of clouds(this)) {
      const [points, rgbas] = [cloud.#points(), cloud.#rgbas()];
      const keep = points.map((p) => !condition(p));
      cloud.#draw(
        points.filter((_, i) => keep[i]),
        rgbas.filter((_, i) => keep[i]),
      );
    }
    return this;
  }
  /** Keeps every `factor`-th point (Manim `thin_out`). */
  thinOut(factor = 5): this {
    for (const cloud of clouds(this)) {
      const [points, rgbas] = [cloud.#points(), cloud.#rgbas()];
      cloud.#draw(
        points.filter((_, i) => i % factor === 0),
        rgbas.filter((_, i) => i % factor === 0),
      );
    }
    return this;
  }
  /** Orders the points by `f` (Manim `sort_points`; by x by default). */
  sortPoints(f: (p: Point) => number = (p) => p[0]): this {
    for (const cloud of clouds(this)) {
      const [points, rgbas] = [cloud.#points(), cloud.#rgbas()];
      const order = points.map((p, i) => [f(p), i] as const).toSorted((a, b) => a[0] - b[0]);
      cloud.#draw(
        order.map(([, i]) => points[i] ?? ORIGIN),
        order.map(([, i]) => rgbas[i] ?? [1, 1, 1, 1]),
      );
    }
    return this;
  }
  /** Moves the colours `alpha` of the way to `color` (Manim `fade_to`). */
  override fadeTo(color: ParsableManimColor, alpha: number, opts: { family?: boolean | null | undefined } = {}): this {
    const target = colorToRgba(color);
    this.#draw(
      this.#points(),
      this.#rgbas().map((c) => lerpRgba(c, target, alpha)),
    );
    for (const child of this.submobjects) if (child instanceof PMobjectMobject) child.fadeTo(color, alpha, opts);
    return this;
  }
  /** The colours of the points of the cloud and its sub-clouds (Manim `get_all_rgbas`). */
  getAllRgbas(): Rgba[] {
    return clouds(this).flatMap((c) => c.#rgbas());
  }
  /** Takes the points of the sub-clouds as its own, and removes the sub-clouds (Manim
   * `ingest_submobjects`). */
  ingestSubmobjects(): this {
    const all = clouds(this);
    const points = all.flatMap((c) => c.#points());
    const rgbas = all.flatMap((c) => c.#rgbas());
    this.remove(...this.submobjects);
    return this.#draw(points, rgbas);
  }
  /** The colour of the first point (Manim `get_color`). */
  override getColor(): Color {
    const first = this.getAllRgbas()[0];
    return first == null ? this.color : rgbaToColor(first);
  }
  /** The point at `alpha` of the list of points (Manim `point_from_proportion`). */
  override pointFromProportion(alpha: number): Point {
    const points = clouds(this).flatMap((c) => c.#points());
    return points[Math.floor(alpha * (points.length - 1))] ?? this.getCenter();
  }
  /** `m.PMobject` (Manim `get_mobject_type_class`). */
  override getMobjectTypeClass(): typeof PMobject {
    return PMobject;
  }
  /** Repeats points until the cloud has as many as `largerMobject` (Manim
   * `align_points_with_larger`). */
  override alignPointsWithLarger(largerMobject: Mobject): this {
    const n = largerMobject instanceof PMobjectMobject ? largerMobject.#points().length : 0;
    const [points, rgbas] = [this.#points(), this.#rgbas()];
    if (points.length === 0 || n <= points.length) return this;
    const at = (i: number): number => Math.floor((i * points.length) / n);
    return this.#draw(
      Array.from({ length: n }, (_, i) => points[at(i)] ?? ORIGIN),
      Array.from({ length: n }, (_, i) => rgbas[at(i)] ?? [1, 1, 1, 1]),
    );
  }
  /** A one-point cloud at `center` (Manim `get_point_mobject`). */
  override getPointMobject(center?: Point | null | undefined): PointMobject {
    return Point(center ?? this.getCenter());
  }
  /** Takes colours and point size `alpha` of the way from `mobject1` to `mobject2` (Manim
   * `interpolate_color`). */
  override interpolateColor(mobject1: Mobject, mobject2: Mobject, alpha: number): this {
    const a = mobject1 instanceof PMobjectMobject ? mobject1.#rgbas() : [];
    const b = mobject2 instanceof PMobjectMobject ? mobject2.#rgbas() : [];
    const points = this.#points();
    const white: Rgba = [1, 1, 1, 1];
    const rgbas = points.map((_, i) => lerpRgba(a[i] ?? white, b[i] ?? white, alpha));
    const w1 = mobject1 instanceof PMobjectMobject ? mobject1.#strokeWidth : this.#strokeWidth;
    const w2 = mobject2 instanceof PMobjectMobject ? mobject2.#strokeWidth : this.#strokeWidth;
    this.#strokeWidth = w1 + (w2 - w1) * alpha;
    return this.#draw(points, rgbas);
  }
  /** Becomes the points of `mobject` from proportion `a` to `b` (Manim
   * `pointwise_become_partial`). */
  override pointwiseBecomePartial(mobject: Mobject, a: number, b: number): this {
    if (!(mobject instanceof PMobjectMobject)) return this;
    const [points, rgbas] = [mobject.#points(), mobject.#rgbas()];
    const [lo, hi] = [Math.floor(a * points.length), Math.floor(b * points.length)];
    return this.#draw(points.slice(lo, hi), rgbas.slice(lo, hi));
  }
}

/** The cloud and every cloud inside it. */
function clouds(m: PMobjectMobject): PMobjectMobject[] {
  return m.getFamily().filter((x): x is PMobjectMobject => x instanceof PMobjectMobject);
}

/** The options of a point cloud (Manim's keyword arguments). */
export interface PMobjectOptions {
  /** The size of a point, in pixels of the 854×480 frame (default 4). */
  strokeWidth?: number | null | undefined;
  /** The colour of new points (default white). */
  color?: ParsableManimColor | null | undefined;
}

function makeCloud<T extends PMobjectMobject>(make: (h: RawMobject) => T, opts: PMobjectOptions, width: number): T {
  const c = make(engine.vGroup([]));
  c.color = opts.color == null ? ink() : rgbaToColor(colorToRgba(opts.color));
  return c.setStrokeWidth(opts.strokeWidth ?? width, false);
}

/** An empty point cloud (Manim `PMobject`): add points with `addPoints`. */
export function PMobject(opts: PMobjectOptions = {}): PMobjectMobject {
  return makeCloud((h) => new PMobjectMobject(h), opts, 4);
}

/** A point cloud of lines (Manim `Mobject1D`): `addLine` puts `density` points on each unit. */
export class Mobject1DMobject extends PMobjectMobject {
  density = 10;
  get epsilon(): number {
    return 1 / this.density;
  }
  override copy(): Mobject1DMobject {
    const d = this.copyCloud(new Mobject1DMobject(raw(this).copy()));
    d.density = this.density;
    return d;
  }
  /** Adds the points of the line from `start` to `end`, `density` on each unit (Manim `add_line`). */
  addLine(start: Point, end: Point, color?: ParsableManimColor | null | undefined): this {
    const length = norm(sub(end, start));
    const points =
      length === 0
        ? [start]
        : arange(0, 1, this.epsilon / length).map((t): Point => add(start, mul(sub(end, start), t)));
    return this.addPoints(points, color == null ? {} : { color });
  }
}

/** `Mobject1D({ density })` (Manim; default density 10). */
export function Mobject1D(opts: PMobjectOptions & { density?: number | null | undefined } = {}): Mobject1DMobject {
  const { density: densityValue = 10, ...rest } = opts;
  const density = densityValue ?? 10;
  const c = makeCloud((h) => new Mobject1DMobject(h), rest, 4);
  c.density = density;
  return c;
}

/** A point cloud of areas (Manim `Mobject2D`). */
export class Mobject2DMobject extends PMobjectMobject {
  density = 25;
  override copy(): Mobject2DMobject {
    const d = this.copyCloud(new Mobject2DMobject(raw(this).copy()));
    d.density = this.density;
    return d;
  }
  get epsilon(): number {
    return 1 / this.density;
  }
}

/** `Mobject2D({ density })` (Manim; default density 25). */
export function Mobject2D(opts: PMobjectOptions & { density?: number | null | undefined } = {}): Mobject2DMobject {
  const { density: densityValue = 25, ...rest } = opts;
  const density = densityValue ?? 25;
  const c = makeCloud((h) => new Mobject2DMobject(h), rest, 4);
  c.density = density;
  return c;
}

/** Point clouds as one (Manim `PGroup`): `PGroup(cloud1, cloud2, opts)`. */
export function PGroup(...args: (PMobjectMobject | PMobjectOptions)[]): PMobjectMobject {
  const pmobs = args.filter((a): a is PMobjectMobject => a instanceof Mobject);
  const opts = args.find((a): a is PMobjectOptions => !(a instanceof Mobject)) ?? {};
  for (const p of pmobs) {
    if (!(p instanceof PMobjectMobject)) wrong("PGroup", "all submobjects must be point clouds (PMobject)");
  }
  return makeCloud((h) => new PMobjectMobject(h), opts, 4).add(...pmobs);
}

/** A disc of points (Manim `PointCloudDot`): rings every `1 / density` up to `radius`. */
export class PointCloudDotMobject extends Mobject1DMobject {
  radius = 2;
  override copy(): PointCloudDotMobject {
    const d = this.copyCloud(new PointCloudDotMobject(raw(this).copy()));
    d.density = this.density;
    d.radius = this.radius;
    return d;
  }
  /** Makes the points again (Manim `init_points`). */
  initPoints(): this {
    this.resetPoints();
    return this.generatePoints();
  }
  /** Adds the rings of points about the centre (Manim `generate_points`). */
  generatePoints(): this {
    const e = this.epsilon;
    const points = arange(e, this.radius, e).flatMap((r) => {
      const n = Math.floor((TAU * (r + e)) / e);
      return Array.from({ length: n }, (_, k): Point => {
        const theta = n === 1 ? 0 : (TAU * k) / (n - 1);
        return [r * Math.cos(theta), r * Math.sin(theta)];
      });
    });
    return this.addPoints(points);
  }
}

/** `PointCloudDot({ center, radius, strokeWidth, density, color })` (Manim; defaults
 * `ORIGIN`, 2, 2, 10 and `PURE_YELLOW`). */
export function PointCloudDot(
  opts: PMobjectOptions & {
    center?: Point | null | undefined;
    radius?: number | null | undefined;
    density?: number | null | undefined;
  } = {},
): PointCloudDotMobject {
  const {
    center: centerValue = ORIGIN,
    radius: radiusValue = 2,
    density: densityValue = 10,
    color: colorValue = PURE_YELLOW,
    strokeWidth: strokeWidthValue = 2,
  } = opts;
  const center = centerValue ?? ORIGIN;
  const radius = radiusValue ?? 2;
  const density = densityValue ?? 10;
  const color = colorValue ?? PURE_YELLOW;
  const strokeWidth = strokeWidthValue ?? 2;
  const c = makeCloud((h) => new PointCloudDotMobject(h), { color, strokeWidth }, 2);
  c.density = density;
  c.radius = radius;
  return c.initPoints().shift(center);
}

/** A cloud of one point (Manim `Point`). */
export class PointMobject extends PMobjectMobject {
  location: Point = ORIGIN;
  override copy(): PointMobject {
    const d = this.copyCloud(new PointMobject(raw(this).copy()));
    d.location = this.location;
    return d;
  }
  /** Makes the point again (Manim `init_points`). */
  initPoints(): this {
    this.resetPoints();
    return this.generatePoints();
  }
  /** Adds the point at `location` (Manim `generate_points`). */
  generatePoints(): this {
    return this.addPoints([this.location]);
  }
}

/** `Point(location, { color })` (Manim; defaults `ORIGIN` and `BLACK`). */
export function Point(location: Point = ORIGIN, opts: PMobjectOptions = {}): PointMobject {
  const { color: colorValue = BLACK, ...rest } = opts;
  const color = colorValue ?? BLACK;
  const p = makeCloud((h) => new PointMobject(h), { color, ...rest }, 4);
  p.location = location;
  return p.initPoints();
}
