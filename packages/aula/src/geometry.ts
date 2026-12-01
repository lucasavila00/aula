// Manim CE's geometry in `m`: the modules `geometry.arc`, `.line`, `.polygram`, `.tips`,
// `.labeled`, `.shape_matchers` and `.boolean_ops`, and `graphing.functions`. The shapes are
// engine nodes; the classes add CE's methods. The tips, the arcs from points, the boolean
// operations and the function graphs make their points here, in TypeScript.
import { BLUE, RED } from "./colors-palette.ts";
import { engine } from "./generated/aula.js";
import type { Mobject as RawMobject } from "./generated/interfaces/aula-engine-engine.js";
import {
  BLACK,
  DEGREES,
  DOWN,
  FRAME_HEIGHT,
  FRAME_WIDTH,
  LEFT,
  MED_SMALL_BUFF,
  MathTex,
  Mobject,
  ORIGIN,
  PI,
  RIGHT,
  SMALL_BUFF,
  TAU,
  UP,
  VGroup,
  WHITE,
  PURE_YELLOW,
  add,
  circleFrames,
  lerp,
  mul,
  norm,
  flatPoints,
  type StyleSettings,
  raw,
  split,
  styled,
  sub,
  wrap,
  wrong,
} from "./engine.ts";
import type { Color, MathTexMobject, Point, Points, StyleOptions } from "./engine.ts";

// --- point helpers ---------------------------------------------------------------------

function clip01(x: number): number {
  return Math.max(0, Math.min(1, x));
}
type Cubic = readonly [Point, Point, Point, Point];

function dot(a: Point, b: Point): number {
  return a[0] * b[0] + a[1] * b[1];
}
function cross(a: Point, b: Point): number {
  return a[0] * b[1] - a[1] * b[0];
}
function angleOf(v: Point): number {
  return Math.atan2(v[1], v[0]);
}
function unit(v: Point): Point {
  const n = norm(v);
  return n === 0 ? [0, 0] : mul(v, 1 / n);
}
function rotated(v: Point, angle: number): Point {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c];
}
function same(a: Point, b: Point, tolerance = 1e-9): boolean {
  return norm(sub(a, b)) <= tolerance;
}
/** A straight curve from `a` to `b`, with its handles at the thirds (Manim's corners). */
function straight(a: Point, b: Point): Point[] {
  return [a, lerp(a, b, 1 / 3), lerp(a, b, 2 / 3), b];
}
/** The control points of straight pieces through `vertices` (Manim `set_points_as_corners`). */
function corners(vertices: readonly Point[]): Point[] {
  return vertices.slice(1).flatMap((v, i) => straight(vertices[i] ?? v, v));
}
function cubics(controlPoints: readonly Point[]): Cubic[] {
  const out: Cubic[] = [];
  for (let i = 0; i + 3 < controlPoints.length; i += 4) {
    const [a, b, c, d] = [controlPoints[i], controlPoints[i + 1], controlPoints[i + 2], controlPoints[i + 3]];
    if (a && b && c && d) out.push([a, b, c, d]);
  }
  return out;
}
function cubicAt(c: Cubic, t: number): Point {
  const u = 1 - t;
  const [a, b, d, e] = c;
  return [
    u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * d[0] + t * t * t * e[0],
    u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * d[1] + t * t * t * e[1],
  ];
}
/** The part of `c` from `a` to `b` (Manim `partial_bezier_points`). */
function cubicPart(c: Cubic, a: number, b: number): Cubic {
  const halves = (k: Cubic, t: number): [Cubic, Cubic] => {
    const [p0, p1, p2, p3] = k;
    const q0 = lerp(p0, p1, t);
    const q1 = lerp(p1, p2, t);
    const q2 = lerp(p2, p3, t);
    const r0 = lerp(q0, q1, t);
    const r1 = lerp(q1, q2, t);
    const s = lerp(r0, r1, t);
    return [
      [p0, q0, r0, s],
      [s, r1, q2, p3],
    ];
  };
  const right = halves(c, a)[1];
  return halves(right, a === 1 ? 0 : (b - a) / (1 - a))[0];
}
function isStraight(c: Cubic): boolean {
  const [a, b, d, e] = c;
  const v = sub(e, a);
  return Math.abs(cross(v, sub(b, a))) < 1e-12 && Math.abs(cross(v, sub(d, a))) < 1e-12;
}
function cubicLength(c: Cubic): number {
  if (isStraight(c)) return norm(sub(c[3], c[0]));
  let total = 0;
  let last = c[0];
  for (let i = 1; i <= 16; i++) {
    const p = cubicAt(c, i / 16);
    total += norm(sub(p, last));
    last = p;
  }
  return total;
}
function arcLength(controlPoints: readonly Point[]): number {
  return cubics(controlPoints).reduce((s, c) => s + cubicLength(c), 0);
}
/** The part of a path from proportion `a` to `b` of its length (Manim `pointwise_become_partial`). */
function pathPart(controlPoints: readonly Point[], a: number, b: number): Point[] {
  const cs = cubics(controlPoints);
  const lengths = cs.map(cubicLength);
  const total = lengths.reduce((s, l) => s + l, 0);
  const out: Point[] = [];
  let run = 0;
  cs.forEach((c, i) => {
    const l = lengths[i] ?? 0;
    const [s, e] = [run, run + l];
    run = e;
    const from = Math.max(a * total, s);
    const to = Math.min(b * total, e);
    if (l === 0 || to <= from) return;
    out.push(...cubicPart(c, (from - s) / l, (to - s) / l));
  });
  return out;
}
/** Manim's `line_intersection` of two lines through point pairs, or undefined when parallel. */
function lineIntersection(l1: readonly [Point, Point], l2: readonly [Point, Point]): Point | undefined {
  const d1 = sub(l1[1], l1[0]);
  const d2 = sub(l2[1], l2[0]);
  const den = cross(d1, d2);
  if (Math.abs(den) < 1e-12) return undefined;
  const t = cross(sub(l2[0], l1[0]), d2) / den;
  return add(l1[0], mul(d1, t));
}
/** Manim's `regular_vertices`: `start_angle` defaults to 0 for an even `n`, else 90°. */
function regularVertices(n: number, radius: number, startAngle?: number): [Point[], number] {
  const start = startAngle ?? (n % 2 === 0 ? 0 : TAU / 4);
  const vs = Array.from({ length: n }, (_, k): Point => {
    const a = start + (k * TAU) / n;
    return [radius * Math.cos(a), radius * Math.sin(a)];
  });
  return [vs, start];
}
/** The points of a node and all its descendants (Manim `get_all_points`). */
function familyPoints(m: Mobject): Point[] {
  return m.getFamily().flatMap((x) => x.getPoints());
}
/** Manim `get_boundary_point`: the point of the family farthest in `direction`. */
function boundaryPoint(m: Mobject, direction: Point): Point {
  const ps = familyPoints(m);
  let best = ps[0] ?? m.getCenter();
  for (const p of ps) if (dot(p, direction) > dot(best, direction)) best = p;
  return best;
}
/** A new path node with these control points and the default shape style. */
function pathNode(controlPoints: readonly Point[]): RawMobject {
  const h = engine.polyline([
    [0, 0],
    [1, 0],
  ]);
  if (controlPoints.length > 0) h.setPoints([...controlPoints]);
  else h.setPoints([]);
  return h;
}
/** Control points of smooth curves through each list of anchors (Manim `make_smooth`). */
function smoothPaths(lines: readonly (readonly Point[])[]): Point[] {
  return lines.flatMap((anchors) => {
    if (anchors.length < 2) return [];
    const h = engine.polyline([
      [0, 0],
      [1, 0],
    ]);
    h.setPointsSmoothly([...anchors]);
    return h.getPoints();
  });
}
/** The handle of child `i` of `parent`, as a new wrapper of class `make`. Only for new nodes. */
function child<T extends Mobject>(parent: Mobject, i: number, make: (h: RawMobject) => T): T | undefined {
  const handles = raw(parent).children();
  const h = i < 0 ? handles.at(i) : handles[i];
  return h === undefined ? undefined : make(h);
}

// --- tips ------------------------------------------------------------------------------

/** An arrow tip: Manim's `ArrowTip`. Its first point is the tip point, and the point half
 * way along its path is the base. */
export class ArrowTipMobject extends Mobject {
  /** The point half way along the path (Manim `base`). */
  get base(): Point {
    return this.pointFromProportion(0.5);
  }
  /** The first point (Manim `tip_point`). */
  get tipPoint(): Point {
    return this.getPoints()[0] ?? this.getCenter();
  }
  /** `tipPoint - base` (Manim `vector`). */
  get vector(): Point {
    return sub(this.tipPoint, this.base);
  }
  /** The angle of `vector` (Manim `tip_angle`). */
  get tipAngle(): number {
    return angleOf(this.vector);
  }
  /** The length of `vector` (Manim `length`), not the number of submobjects. */
  override get length(): number {
    return norm(this.vector);
  }
  override copy(): ArrowTipMobject {
    return new ArrowTipMobject(raw(this).copy());
  }
}

/** The tip of a stealth arrow: its `length` is 1.6 times `vector`. */
export class StealthTipMobject extends ArrowTipMobject {
  override get length(): number {
    return norm(this.vector) * 1.6;
  }
  override copy(): StealthTipMobject {
    return new StealthTipMobject(raw(this).copy());
  }
}

/** The options of a tip (Manim's keyword arguments). */
export type TipOptions = StyleOptions & { length?: number; width?: number; startAngle?: number };
/** A tip shape: `m.ArrowTriangleFilledTip`, `m.StealthTip`, … */
export type TipShape = (opts?: TipOptions) => ArrowTipMobject;

/** Manim's `ArrowTip` is abstract: make a tip with one of the tip shapes. */
export function ArrowTip(): ArrowTipMobject {
  return wrong(
    "ArrowTip",
    "ArrowTip is abstract",
    "use m.ArrowTriangleFilledTip, m.ArrowTriangleTip, m.ArrowCircleTip, m.ArrowSquareTip or m.StealthTip",
  );
}
function polygonTip(vertices: readonly Point[], o: TipOptions, fill: number, stroke: number): ArrowTipMobject {
  const t = new ArrowTipMobject(pathNode(corners(vertices)));
  return styled(t, { fillOpacity: fill, strokeWidth: stroke, ...o });
}
/** A triangle tip that points left before it is placed (Manim `ArrowTriangleTip`). Alone, it is
 * blue, as Manim's `Triangle`; on a path, it takes the colour of the path. */
export function ArrowTriangleTip(opts: TipOptions = {}): ArrowTipMobject {
  const { fillOpacity = 0, strokeWidth = 3, length = 0.35, width = 0.35, startAngle = PI, ...style } = opts;
  const [vs] = regularVertices(3, 1, startAngle);
  const t = polygonTip([...vs, vs[0] ?? ORIGIN], { color: BLUE, ...style }, fillOpacity, strokeWidth);
  return t.stretchToFitWidth(length).stretchToFitHeight(width);
}
export function ArrowTriangleFilledTip(opts: TipOptions = {}): ArrowTipMobject {
  return ArrowTriangleTip({ fillOpacity: 1, strokeWidth: 0, ...opts });
}
/** A circle tip (Manim `ArrowCircleTip`): its path starts at angle 0, as in Manim. */
export function ArrowCircleTip(opts: TipOptions = {}): ArrowTipMobject {
  const { fillOpacity = 0, strokeWidth = 3, length = 0.35, startAngle: _ = PI, ...style } = opts;
  const t = new ArrowTipMobject(engine.circle(1));
  styled(t, { color: RED, fillOpacity, strokeWidth, ...style });
  return t.stretchToFitWidth(length).stretchToFitHeight(length);
}
export function ArrowCircleFilledTip(opts: TipOptions = {}): ArrowTipMobject {
  return ArrowCircleTip({ fillOpacity: 1, strokeWidth: 0, ...opts });
}
/** A square tip (Manim `ArrowSquareTip`): a corner is the tip point. */
export function ArrowSquareTip(opts: TipOptions = {}): ArrowTipMobject {
  const { fillOpacity = 0, strokeWidth = 3, length = 0.35, startAngle: _ = PI, ...style } = opts;
  const h = length / 2;
  const vs: Point[] = [
    [h, h],
    [-h, h],
    [-h, -h],
    [h, -h],
    [h, h],
  ];
  return polygonTip(vs, style, fillOpacity, strokeWidth);
}
export function ArrowSquareFilledTip(opts: TipOptions = {}): ArrowTipMobject {
  return ArrowSquareTip({ fillOpacity: 1, strokeWidth: 0, ...opts });
}
/** A stealth tip (Manim `StealthTip`). */
export function StealthTip(opts: TipOptions = {}): StealthTipMobject {
  const { fillOpacity = 1, strokeWidth = 3, length = 0.35 / 2, startAngle: _ = PI, ...style } = opts;
  const vs: Point[] = [
    [2, 0],
    [-1.2, 1.6],
    [0, 0],
    [-1.2, -1.6],
    [2, 0],
  ];
  const t = styled(new StealthTipMobject(pathNode(corners(vs))), { fillOpacity, strokeWidth, ...style });
  return t.scale(length / t.length);
}

// --- TipableVMobject -------------------------------------------------------------------

/** The options of `addTip`, `createTip` and `getUnpositionedTip` (Manim's keyword arguments). */
export interface AddTipOptions {
  /** A tip to add as it is. */
  tip?: ArrowTipMobject;
  tipShape?: TipShape;
  tipLength?: number;
  tipWidth?: number;
  atStart?: boolean;
}

/** The options of a TipableVMobject: the default tip length and the style of its tips. */
export type TipableOptions = StyleOptions & { tipLength?: number; tipStyle?: StyleOptions };

/** A path that can have a tip at each end (Manim `TipableVMobject`). */
export class TipableVMobjectMobject extends Mobject {
  tipLength = 0.35;
  tipStyle: StyleOptions = {};
  #tip: ArrowTipMobject | undefined;
  #startTip: ArrowTipMobject | undefined;

  /** A copy with the same class, tips and settings. */
  override copy(): this {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- every subclass takes one handle
    const make = this.constructor as new (h: RawMobject) => this;
    const c = new make(raw(this).copy());
    c.takeSettings(this);
    return c;
  }
  /** Copies the settings of `from` (a copy of the same node) to this copy. */
  protected takeSettings(from: this): void {
    this.tipLength = from.tipLength;
    this.tipStyle = from.tipStyle;
    const kids = from.submobjects;
    const mine = raw(this).children();
    const at = (t: ArrowTipMobject | undefined): ArrowTipMobject | undefined => {
      const i = t === undefined ? -1 : kids.indexOf(t);
      const h = mine[i];
      return i < 0 || h === undefined
        ? undefined
        : t instanceof StealthTipMobject
          ? new StealthTipMobject(h)
          : new ArrowTipMobject(h);
    };
    this.#tip = at(from.#tip);
    this.#startTip = at(from.#startTip);
  }

  /** Adds a tip (Manim `add_tip`): `tip` as it is, or a new tip of `tipShape`. The path is
   * shortened to end at the base of the tip. A tip at the end makes the Mobject an arrow
   * for the arrow checks. */
  override addTip(opts: AddTipOptions = {}): this {
    const { tip: given, atStart = false, ...make } = opts;
    const t = given === undefined ? this.createTip({ ...make, atStart }) : this.positionTip(given, atStart);
    if (atStart) {
      this.resetEndpointsBasedOnTip(t, true);
      this.add(t);
    } else {
      // The engine's tip marks the node as an arrow; the new tip takes its place, first.
      const others = this.submobjects;
      this.remove(others);
      const ps = this.getPoints();
      raw(this).addTip(t.length, t.length, false);
      this.remove(this.submobjects);
      this.setPoints(ps);
      this.resetEndpointsBasedOnTip(t, false);
      this.add(t, ...others);
    }
    return this.assignTipAttr(t, atStart);
  }
  /** A new tip, placed at the start or the end (Manim `create_tip`). */
  createTip(opts: Omit<AddTipOptions, "tip"> = {}): ArrowTipMobject {
    const { atStart = false, ...make } = opts;
    return this.positionTip(this.getUnpositionedTip(make), atStart);
  }
  /** A new tip in the colour of the path, not placed yet (Manim `get_unpositioned_tip`). */
  getUnpositionedTip(opts: Omit<AddTipOptions, "tip" | "atStart"> = {}): ArrowTipMobject {
    const shape = opts.tipShape ?? ArrowTriangleFilledTip;
    const length = opts.tipLength ?? this.getDefaultTipLength();
    const color = this.getStrokeColor();
    const width = opts.tipWidth ?? (shape === ArrowTriangleFilledTip ? this.getDefaultTipLength() : undefined);
    return shape({
      length,
      ...(width === undefined ? {} : { width }),
      fillColor: color,
      strokeColor: color,
      ...this.tipStyle,
    });
  }
  /** Turns and moves `tip` so that its tip point is at the end (or the start) and it points
   * along the path (Manim `position_tip`). */
  positionTip(tip: ArrowTipMobject, atStart = false): ArrowTipMobject {
    const ps = this.getPoints();
    const anchor = atStart ? ps[0] : ps.at(-1);
    if (anchor === undefined) return wrong("addTip", "the Mobject has no path of its own to put a tip on");
    const inward = (atStart ? ps.slice(1) : ps.slice(0, -1).toReversed()).find((p) => !same(p, anchor));
    const handle = inward ?? anchor;
    tip.rotate(angleOf(sub(handle, anchor)) - PI - tip.tipAngle);
    tip.shift(sub(anchor, tip.tipPoint));
    return tip;
  }
  /** Moves the end of the path (or its start) to the base of `tip` (Manim
   * `reset_endpoints_based_on_tip`). */
  resetEndpointsBasedOnTip(tip: ArrowTipMobject, atStart: boolean): this {
    if (!(this instanceof ArrowMobject)) {
      // Manim's put_start_and_end_on: the whole family scales and turns about the start, so a
      // tip that is already on keeps its tip point and turns with the path.
      const [start, end] = [this.getStart(), this.getEnd()];
      if (same(start, end, 0)) return this;
      const [s1, e1] = atStart ? [tip.base, end] : [start, tip.base];
      const [v0, v1] = [sub(end, start), sub(e1, s1)];
      return this.scale(norm(v1) / norm(v0), { aboutPoint: start })
        .rotate(angleOf(v1) - angleOf(v0), { aboutPoint: start })
        .shift(sub(s1, start));
    }
    // An arrow's scale keeps its tips (Manim `Arrow.scale`): only the own path moves.
    const ps = this.getPoints();
    const [start, end] = [ps[0], ps.at(-1)];
    if (start === undefined || end === undefined || same(start, end, 0)) return this;
    const [s1, e1] = atStart ? [tip.base, end] : [start, tip.base];
    const [v0, v1] = [sub(end, start), sub(e1, s1)];
    const k = norm(v1) / norm(v0);
    const turn = angleOf(v1) - angleOf(v0);
    return this.setPoints(ps.map((p) => add(s1, rotated(mul(sub(p, start), k), turn))));
  }
  /** Keeps `tip` as the tip at the end, or at the start (Manim `assign_tip_attr`). */
  assignTipAttr(tip: ArrowTipMobject, atStart: boolean): this {
    if (atStart) this.#startTip = tip;
    else this.#tip = tip;
    return this;
  }
  hasTip(): boolean {
    return this.#tip !== undefined && this.contains(this.#tip);
  }
  hasStartTip(): boolean {
    return this.#startTip !== undefined && this.contains(this.#startTip);
  }
  /** Removes the tips and gives them as a group; the path keeps its ends (Manim `pop_tips`). */
  popTips(): Mobject {
    const [start, end] = [this.getStart(), this.getEnd()];
    const result = VGroup();
    const tips = [this.hasTip() ? this.#tip : undefined, this.hasStartTip() ? this.#startTip : undefined];
    for (const t of tips) {
      if (t === undefined) continue;
      this.remove(t);
      result.add(t);
    }
    if (result.length > 0) this.putStartAndEndOn(start, end);
    return result;
  }
  /** The tips, the end tip first (Manim `get_tips`). */
  getTips(): Mobject {
    return VGroup([this.#tip, this.#startTip].filter((t) => t !== undefined));
  }
  /** The end tip, else the start tip. No tip is an error (Manim `get_tip`). */
  getTip(): ArrowTipMobject {
    const t = this.#tip ?? this.#startTip;
    return t ?? wrong("getTip", "the Mobject has no tip", "add one with addTip()");
  }
  getDefaultTipLength(): number {
    return this.tipLength;
  }
  /** The second control point (Manim `get_first_handle`). */
  getFirstHandle(): Point {
    return this.getPoints()[1] ?? this.getStart();
  }
  /** The control point before the last (Manim `get_last_handle`). */
  getLastHandle(): Point {
    return this.getPoints().at(-2) ?? this.getEnd();
  }
  /** The tip point of the end tip, else the end of the path. */
  override getEnd(): Point {
    if (this.hasTip() && this.#tip) return this.#tip.tipPoint;
    return this.getPoints().at(-1) ?? super.getEnd();
  }
  /** The tip point of the start tip, else the start of the path. */
  override getStart(): Point {
    if (this.hasStartTip() && this.#startTip) return this.#startTip.tipPoint;
    return this.getPoints()[0] ?? super.getStart();
  }
  /** The distance from `getStart()` to `getEnd()`. */
  override getLength(): number {
    return norm(sub(this.getEnd(), this.getStart()));
  }
}

/** An empty path that can have tips (Manim `TipableVMobject`). */
export function TipableVMobject(opts: TipableOptions = {}): TipableVMobjectMobject {
  return tipable(new TipableVMobjectMobject(pathNode([])), opts);
}
function tipable<T extends TipableVMobjectMobject>(m: T, opts: TipableOptions): T {
  const { tipLength = 0.35, tipStyle = {}, ...style } = opts;
  m.tipLength = tipLength;
  m.tipStyle = tipStyle;
  return styled(m, style);
}

// --- arcs ------------------------------------------------------------------------------

/** An arc: Manim's `Arc`, with its centre methods. */
export class ArcMobject extends TipableVMobjectMobject {
  /** The centre of the circle of the first curve (Manim `get_arc_center`), or the origin when
   * the first curve is straight. aula prints no warning. */
  getArcCenter(_opts: { warning?: boolean } = {}): Point {
    const [a1, h1, h2, a2] = this.getPoints();
    if (!a1 || !h1 || !h2 || !a2) return ORIGIN;
    if (same(a1, a2, 0)) return a1;
    const n1 = rotated(sub(h1, a1), TAU / 4);
    const n2 = rotated(sub(h2, a2), TAU / 4);
    return lineIntersection([a1, add(a1, n1)], [a2, add(a2, n2)]) ?? ORIGIN;
  }
  moveArcCenterTo(point: Point): this {
    return this.shift(sub(point, this.getArcCenter()));
  }
  /** The angle of the last point about the centre, from 0 to TAU (Manim `stop_angle`). */
  stopAngle(): number {
    const end = this.getPoints().at(-1) ?? ORIGIN;
    const a = angleOf(sub(end, this.getArcCenter())) % TAU;
    return a < 0 ? a + TAU : a;
  }
}

/** The options of Arc (Manim's keyword arguments). */
export type ArcOptions = TipableOptions & {
  radius?: number;
  startAngle?: number;
  angle?: number;
  /** The number of anchors: `numComponents - 1` curves. */
  numComponents?: number;
  arcCenter?: Point;
};

/** An arc of `radius` about `arcCenter`, counter-clockwise from `startAngle` by `angle`. */
export function Arc(opts: ArcOptions = {}): ArcMobject {
  const { radius = 1, startAngle = 0, angle = TAU / 4, numComponents = 9, arcCenter = ORIGIN, ...rest } = opts;
  const m = new ArcMobject(engine.arc(radius, startAngle, angle, Math.max(2, Math.round(numComponents))));
  return tipable(m.shift(arcCenter), rest);
}

/** The options of ArcBetweenPoints (Manim's keyword arguments). */
export type ArcBetweenPointsOptions = Omit<ArcOptions, "startAngle" | "arcCenter"> & { angle?: number };

/** An arc from `start` to `end` that turns by `angle`, or on a circle of `radius` (Manim
 * `ArcBetweenPoints`). A positive angle bends it counter-clockwise. */
export function ArcBetweenPoints(start: Point, end: Point, opts: ArcBetweenPointsOptions = {}): ArcMobject {
  const { radius, ...rest } = opts;
  let { angle = TAU / 4 } = opts;
  if (radius !== undefined) {
    const sign = radius < 0 ? -2 : 2;
    const r = Math.abs(radius);
    const half = norm(sub(start, end)) / 2;
    if (r < half) {
      wrong(
        "ArcBetweenPoints",
        `the radius ${String(r)} is smaller than half the distance between the points (${String(half)})`,
      );
    }
    const height = r - Math.sqrt(r * r - half * half);
    angle = Math.acos((r - height) / r) * sign;
  }
  const arc = Arc({ ...rest, radius: radius ?? 1, angle });
  if (angle === 0) arc.setPoints(straight(LEFT, RIGHT));
  return arc.putStartAndEndOn(start, end);
}

/** The options of CurvedArrow and CurvedDoubleArrow. */
export type CurvedArrowOptions = ArcBetweenPointsOptions & {
  tipShape?: TipShape;
  tipShapeStart?: TipShape;
  tipShapeEnd?: TipShape;
};

/** An arc from `startPoint` to `endPoint` with a tip at the end (Manim `CurvedArrow`). The
 * default `angle` (TAU / 4) bends it counter-clockwise. */
export function CurvedArrow(startPoint: Point, endPoint: Point, opts: CurvedArrowOptions = {}): ArcMobject {
  const { tipShape, tipShapeEnd, tipShapeStart: _, ...rest } = opts;
  const shape = tipShapeEnd ?? tipShape;
  return ArcBetweenPoints(startPoint, endPoint, rest).addTip(shape === undefined ? {} : { tipShape: shape });
}
/** A CurvedArrow with a tip at both ends (Manim `CurvedDoubleArrow`). */
export function CurvedDoubleArrow(startPoint: Point, endPoint: Point, opts: CurvedArrowOptions = {}): ArcMobject {
  const { tipShapeStart, ...rest } = opts;
  const arrow = CurvedArrow(startPoint, endPoint, rest);
  return arrow.addTip({ atStart: true, ...(tipShapeStart === undefined ? {} : { tipShape: tipShapeStart }) });
}

/** A circle: Manim's `Circle`, with `surround`, `pointAtAngle` and `fromThreePoints`. */
export class CircleMobject extends ArcMobject {
  /** Fits the circle around `mobject` and grows it by `bufferFactor` (Manim `surround`). */
  override surround(
    mobject: Mobject,
    opts: { dimToMatch?: number; stretch?: boolean; bufferFactor?: number } = {},
  ): this {
    const { dimToMatch = 0, stretch = false, bufferFactor = 1.2 } = opts;
    this.replace(mobject, { dimToMatch, stretch });
    this.width = Math.hypot(mobject.width, mobject.height);
    return this.scale(bufferFactor);
  }
  /** The point at `angle` (radians from the start of the circle, Manim `point_at_angle`). */
  pointAtAngle(angle: number): Point {
    const p = angle / TAU;
    return this.pointFromProportion(p - Math.floor(p));
  }
  /** The circle through three points (Manim `Circle.from_three_points`). */
  fromThreePoints(p1: Point, p2: Point, p3: Point, opts: StyleOptions = {}): CircleMobject {
    return circleThrough(p1, p2, p3, opts);
  }
}

function bisector(a: Point, b: Point): [Point, Point] {
  const m = lerp(a, b, 0.5);
  return [m, add(m, rotated(sub(b, a), TAU / 4))];
}
function circleThrough(p1: Point, p2: Point, p3: Point, opts: StyleOptions): CircleMobject {
  const center = lineIntersection(bisector(p1, p2), bisector(p2, p3));
  if (center === undefined) return wrong("Circle.fromThreePoints", "the three points are on one line");
  return Circle({ ...opts, radius: norm(sub(p1, center)) }).shift(center);
}

/** A circle of `radius` (Manim `Circle`). */
export function Circle(opts: StyleOptions & { radius?: number } = {}): CircleMobject {
  const { radius = 1, ...style } = opts;
  return styled(new CircleMobject(engine.circle(radius)), { color: RED, ...style });
}
/** The circle through three points (Manim `Circle.from_three_points`). */
Circle.fromThreePoints = (p1: Point, p2: Point, p3: Point, opts: StyleOptions = {}): CircleMobject =>
  circleThrough(p1, p2, p3, opts);
circleFrames.add(Circle);

/** A filled dot: Manim's `fillOpacity` 1 and `strokeWidth` 0. */
export function Dot(point: Point = ORIGIN, opts: StyleOptions & { radius?: number } = {}): CircleMobject {
  const { radius = 0.08, ...style } = opts;
  return styled(new CircleMobject(engine.dot(point, radius, WHITE)), style);
}
/** A dot with a white ring (Manim `AnnotationDot`). */
export function AnnotationDot(opts: StyleOptions & { radius?: number; point?: Point } = {}): CircleMobject {
  const { radius = 0.08 * 1.3, strokeWidth = 5, strokeColor = WHITE, fillColor = BLUE, point, ...rest } = opts;
  return Dot(point ?? ORIGIN, { radius, strokeWidth, strokeColor, fillColor, ...rest });
}
/** A dot with a label in it (Manim `LabeledDot`). A string becomes a black `MathTex`. */
export function LabeledDot(
  label: string | Mobject,
  opts: StyleOptions & { radius?: number; buff?: number; point?: Point } = {},
): CircleMobject {
  const { radius, buff = SMALL_BUFF, point, ...style } = opts;
  const text = typeof label === "string" ? MathTex(label, { color: BLACK }) : label;
  const r = radius ?? buff + Math.hypot(text.width, text.height) / 2;
  const d = Dot(point ?? ORIGIN, { radius: r, ...style });
  text.moveTo(d.getCenter());
  return d.add(text);
}
export function Ellipse(opts: StyleOptions & { width?: number; height?: number } = {}): CircleMobject {
  const { width = 2, height = 1, ...style } = opts;
  return styled(new CircleMobject(engine.ellipse(width, height)), { color: RED, ...style });
}
/** The options of AnnularSector (Manim's keyword arguments). */
export type AnnularSectorOptions = StyleOptions & {
  innerRadius?: number;
  outerRadius?: number;
  angle?: number;
  startAngle?: number;
  arcCenter?: Point;
};
/** A filled ring piece: Manim's `fillOpacity` 1 and `strokeWidth` 0. */
export function AnnularSector(opts: AnnularSectorOptions = {}): ArcMobject {
  const { innerRadius = 1, outerRadius = 2, angle = TAU / 4, startAngle = 0, arcCenter = ORIGIN, ...style } = opts;
  const m = new ArcMobject(engine.annularSector(innerRadius, outerRadius, angle, startAngle));
  return styled(m, style).shift(arcCenter);
}
/** A filled circle piece (Manim `Sector`): an AnnularSector with inner radius 0. */
export function Sector(
  opts: Omit<AnnularSectorOptions, "innerRadius" | "outerRadius"> & { radius?: number } = {},
): ArcMobject {
  const { radius = 1, ...rest } = opts;
  return AnnularSector({ ...rest, innerRadius: 0, outerRadius: radius });
}
/** A filled ring (Manim `Annulus`): the outer circle and the inner circle backwards. */
export function Annulus(
  opts: StyleOptions & { innerRadius?: number; outerRadius?: number; arcCenter?: Point } = {},
): CircleMobject {
  const { innerRadius = 1, outerRadius = 2, arcCenter = ORIGIN, ...style } = opts;
  const m = new CircleMobject(engine.circle(outerRadius));
  const inner = new CircleMobject(engine.circle(innerRadius)).getPoints().toReversed();
  m.setPoints([...m.getPoints(), ...inner]);
  styled(m, { fillOpacity: 1, strokeWidth: 0, color: WHITE });
  return styled(m, style).shift(arcCenter);
}

function isList<T>(v: T | readonly T[] | undefined): v is readonly T[] {
  return Array.isArray(v);
}

/** A path with the arcs as submobjects (Manim `ArcPolygon` and `ArcPolygonFromArcs`). */
export class ArcPolygonMobject extends Mobject {
  /** The arcs (Manim `arcs`). */
  get arcs(): Mobject[] {
    return this.submobjects;
  }
  override copy(): ArcPolygonMobject {
    return new ArcPolygonMobject(raw(this).copy());
  }
}

/** The options of ArcPolygon (Manim's keyword arguments). */
export type ArcPolygonOptions = StyleOptions & {
  angle?: number;
  radius?: number;
  /** The options of every arc, or of each arc. */
  arcConfig?: ArcBetweenPointsOptions | readonly ArcBetweenPointsOptions[];
};

/** A closed path of arcs between the vertices (Manim `ArcPolygon`): `ArcPolygon(...vertices, opts)`. */
export function ArcPolygon(...args: (Points | ArcPolygonOptions)[]): ArcPolygonMobject {
  const [items, o = {}] = split<Points, ArcPolygonOptions>(args);
  const { angle = PI / 4, radius, arcConfig, ...style } = o;
  const vs = flatPoints(items);
  const n = vs.length;
  const configs = isList(arcConfig) ? arcConfig : undefined;
  const single = isList(arcConfig) ? undefined : arcConfig;
  if (configs !== undefined && configs.length !== n) {
    wrong("ArcPolygon", `arcConfig has ${String(configs.length)} entries for ${String(n)} vertices`);
  }
  const arcs = vs.map((v, k) => {
    const c: ArcBetweenPointsOptions = configs?.[k] ?? single ?? (radius ? { radius } : { angle });
    return ArcBetweenPoints(v, vs[(k + 1) % n] ?? v, c);
  });
  const m = new ArcPolygonMobject(pathNode(arcs.flatMap((a) => a.getPoints())));
  styled(m, style);
  return m.add(arcs);
}

/** A closed path of the arcs, with straight lines between them (Manim `ArcPolygonFromArcs`). */
export function ArcPolygonFromArcs(...args: (Mobject | StyleOptions)[]): ArcPolygonMobject {
  const [arcs, style] = split<Mobject, StyleOptions>(args);
  if (!arcs.every((a) => a instanceof ArcMobject)) {
    wrong("ArcPolygonFromArcs", "all the arguments must be arcs (m.Arc or m.ArcBetweenPoints)");
  }
  const ps: Point[] = [];
  arcs.forEach((a1, i) => {
    const a2 = arcs[(i + 1) % arcs.length] ?? a1;
    const own = a1.getPoints();
    ps.push(...own);
    const [from, to] = [a1.getEnd(), a2.getStart()];
    const ratio = norm(sub(to, from)) / arcLength(own);
    if (!Number.isFinite(ratio)) return;
    const n = Math.max(1, Math.floor((own.length / 4) * ratio) + 1);
    for (let k = 0; k < n; k++) ps.push(...straight(lerp(from, to, k / n), lerp(from, to, (k + 1) / n)));
  });
  const m = new ArcPolygonMobject(pathNode(ps));
  styled(m, style);
  return m.add(arcs);
}

/** An arc of `radius` that touches both lines (Manim `TangentialArc`). `corner` picks the
 * corner: the sign along each line from the intersection. */
export function TangentialArc(
  line1: Mobject,
  line2: Mobject,
  radius: number,
  opts: ArcBetweenPointsOptions & { corner?: readonly [number, number] } = {},
): ArcMobject {
  const { corner = [1, 1], ...rest } = opts;
  const at = lineIntersection([line1.getStart(), line1.getEnd()], [line2.getStart(), line2.getEnd()]);
  if (at === undefined) return wrong("TangentialArc", "the lines are parallel");
  const u1 = mul(line1.getUnitVector(), corner[0]);
  const u2 = mul(line2.getUnitVector(), corner[1]);
  const cornerAngle = Math.acos(Math.max(-1, Math.min(1, dot(u1, u2))));
  const d = radius / Math.tan(cornerAngle / 2);
  const [t1, t2] = [add(at, mul(u1, d)), add(at, mul(u2, d))];
  const [s, e] = cross(u1, u2) < 0 ? [t1, t2] : [t2, t1];
  return ArcBetweenPoints(s, e, { ...rest, radius });
}

// --- lines -----------------------------------------------------------------------------

/** The options of Line (Manim's keyword arguments). */
export type LineOptions = TipableOptions & { buff?: number; pathArc?: number };

/** A point, or a mobject: its centre, or its boundary point toward the other end (Manim
 * `Line._pointify`). */
function pointify(v: Point | Mobject, direction?: Point): Point {
  if (!(v instanceof Mobject)) return v;
  return direction === undefined ? v.getCenter() : boundaryPoint(v, direction);
}
function ends(start: Point | Mobject, end: Point | Mobject): [Point, Point] {
  const v = unit(sub(pointify(end), pointify(start)));
  return [pointify(start, v), pointify(end, mul(v, -1))];
}

/** A line: Manim's `Line`, with its methods. */
export class LineMobject extends TipableVMobjectMobject {
  /** Sets the points from `start` to `end` with `buff` and `pathArc` (Manim `set_points_by_ends`). */
  setPointsByEnds(start: Point | Mobject, end: Point | Mobject, opts: { buff?: number; pathArc?: number } = {}): this {
    const [s, e] = ends(start, end);
    const h = engine.line(s, e, opts.buff ?? 0, opts.pathArc ?? 0);
    return this.setPoints(h.getPoints());
  }
  /** Bends the line into an arc of `newValue` between its ends (Manim `set_path_arc`). */
  setPathArc(newValue: number): this {
    return this.setPointsByEnds(this.getStart(), this.getEnd(), { pathArc: newValue });
  }
  /** The point of the line (made infinite) nearest to `point` (Manim `get_projection`). */
  getProjection(point: Point): Point {
    const s = this.getStart();
    const u = unit(sub(this.getEnd(), s));
    return add(s, mul(u, dot(sub(point, s), u)));
  }
  /** `tan(getAngle())` (Manim `get_slope`). */
  getSlope(): number {
    return Math.tan(this.getAngle());
  }
  /** Turns the line about `aboutPoint` (default its start) to the angle `angle` (Manim `set_angle`). */
  setAngle(angle: number, opts: { aboutPoint?: Point } = {}): this {
    return this.rotate(angle - this.getAngle(), { aboutPoint: opts.aboutPoint ?? this.getStart() });
  }
  /** Scales the line about its centre to `length` (Manim `set_length`). */
  setLength(length: number): this {
    return this.scale(length / this.getLength());
  }
}

/** A line from `start` to `end`, points or mobjects. `buff` leaves a gap at both ends;
 * `pathArc` bends it into an arc of that angle (counter-clockwise for a positive angle). */
export function Line(start: Point | Mobject = LEFT, end: Point | Mobject = RIGHT, opts: LineOptions = {}): LineMobject {
  const { buff = 0, pathArc = 0, ...rest } = opts;
  const [s, e] = ends(start, end);
  return tipable(new LineMobject(engine.line(s, e, buff, pathArc)), rest);
}

/** A dashed line: Manim's `DashedLine`. Its dashes are its submobjects. */
export class DashedLineMobject extends LineMobject {
  override getStart(): Point {
    return this.submobjects[0]?.getStart() ?? super.getStart();
  }
  override getEnd(): Point {
    return this.submobjects.at(-1)?.getEnd() ?? super.getEnd();
  }
  override getFirstHandle(): Point {
    return this.submobjects[0]?.getPoints()[1] ?? super.getFirstHandle();
  }
  override getLastHandle(): Point {
    return this.submobjects.at(-1)?.getPoints()[2] ?? super.getLastHandle();
  }
}

/** The options of DashedLine (Manim's keyword arguments). */
export type DashedLineOptions = LineOptions & {
  dashLength?: number;
  /** The share of each dash period that is drawn. */
  dashedRatio?: number;
  /** The number of dashes, in place of `dashLength` (not in Manim). */
  numDashes?: number;
};

/** A dashed line (Manim `DashedLine`): `max(2, ceil(length / dashLength * dashedRatio))` dashes. */
export function DashedLine(
  start: Point | Mobject = LEFT,
  end: Point | Mobject = RIGHT,
  opts: DashedLineOptions = {},
): DashedLineMobject {
  const { dashLength = 0.05, dashedRatio = 0.5, numDashes, buff = 0, pathArc = 0, ...rest } = opts;
  const [s, e] = ends(start, end);
  const line = engine.line(s, e, buff, pathArc);
  const length = norm(sub(e, s));
  const n = numDashes ?? Math.max(2, Math.ceil((length / dashLength) * dashedRatio));
  const m = new DashedLineMobject(engine.dashed(line, n, 0.5, 0, true));
  if (dashedRatio !== 0.5) {
    const whole = line.getPoints();
    const dash = dashedRatio / n;
    const gap = n === 1 ? 1 - dashedRatio : (1 - dashedRatio) / (n - 1);
    m.submobjects.forEach((d, i) => d.setPoints(pathPart(whole, i * (dash + gap), i * (dash + gap) + dash)));
  }
  return tipable(m, rest);
}

/** A line of `length` that touches `vmob` at proportion `alpha` (Manim `TangentLine`). */
export function TangentLine(
  vmob: Mobject,
  alpha: number,
  opts: LineOptions & { length?: number; dAlpha?: number } = {},
): LineMobject {
  const { length = 1, dAlpha = 1e-6, ...rest } = opts;
  const line = Line(
    vmob.pointFromProportion(clip01(alpha - dAlpha)),
    vmob.pointFromProportion(clip01(alpha + dAlpha)),
    rest,
  );
  return line.scale(length / line.getLength());
}

/** Two short lines at a right angle (Manim `Elbow`), turned by `angle` about the origin. */
export function Elbow(opts: StyleOptions & { width?: number; angle?: number } = {}): Mobject {
  const { width = 0.2, angle = 0, ...style } = opts;
  const m = styled(wrap(pathNode(corners([UP, add(UP, RIGHT), RIGHT]))), style);
  return m.scale(width / m.width, { aboutPoint: ORIGIN }).rotate(angle, { aboutPoint: ORIGIN });
}

/** The options of Arrow (Manim's keyword arguments). */
export type ArrowSettings = LineOptions & {
  color?: Color;
  strokeWidth?: number;
  maxTipLengthToLengthRatio?: number;
  maxStrokeWidthToLengthRatio?: number;
  tipShape?: TipShape;
  tipShapeStart?: TipShape;
  tipShapeEnd?: TipShape;
};

/** Sets the stroke width of `m` only, not of its submobjects (Manim `family=False`). */
function setOwnStrokeWidth(m: Mobject, width: number): void {
  const others = m.getFamily().slice(1);
  const widths = others.map((x) => x.getStrokeWidth());
  m.setStroke({ width });
  others.forEach((x, i) => x.setStroke({ width: widths[i] ?? 0 }));
}

/** An arrow: Manim's `Arrow`. Its first submobject is the tip. */
export class ArrowMobject extends LineMobject {
  maxTipLengthToLengthRatio = 0.25;
  maxStrokeWidthToLengthRatio = 5;
  initialStrokeWidth = 6;

  protected override takeSettings(from: this): void {
    super.takeSettings(from);
    this.maxTipLengthToLengthRatio = from.maxTipLengthToLengthRatio;
    this.maxStrokeWidthToLengthRatio = from.maxStrokeWidthToLengthRatio;
    this.initialStrokeWidth = from.initialStrokeWidth;
  }
  /** Scales the arrow. The tips keep their size unless `scaleTips` (Manim `Arrow.scale`). */
  override scale(factor: number, opts: { scaleTips?: boolean; aboutPoint?: Point; aboutEdge?: Point } = {}): this {
    const { scaleTips = false, ...about } = opts;
    if (this.getLength() === 0) return this;
    if (scaleTips) {
      super.scale(factor, about);
      return this.setStrokeWidthFromLength();
    }
    const [hasTip, hasStartTip] = [this.hasTip(), this.hasStartTip()];
    const old = hasTip || hasStartTip ? this.popTips().submobjects : [];
    super.scale(factor, about);
    this.setStrokeWidthFromLength();
    const [end, start] = [hasTip ? old[0] : undefined, hasStartTip ? old.at(-1) : undefined];
    if (end instanceof ArrowTipMobject) this.addTip({ tip: end });
    if (start instanceof ArrowTipMobject) this.addTip({ tip: start, atStart: true });
    return this;
  }
  /** `min(tipLength, maxTipLengthToLengthRatio * length)` (Manim `get_default_tip_length`). */
  override getDefaultTipLength(): number {
    return Math.min(this.tipLength, this.maxTipLengthToLengthRatio * this.getLength());
  }
  private setStrokeWidthFromLength(): this {
    const width = Math.min(this.initialStrokeWidth, this.maxStrokeWidthToLengthRatio * this.getLength());
    setOwnStrokeWidth(this, width);
    return this;
  }
}

function makeArrow<T extends ArrowMobject>(
  start: Point | Mobject,
  end: Point | Mobject,
  o: ArrowSettings,
  make: (h: RawMobject) => T,
  double: boolean,
): T {
  const {
    color = WHITE,
    strokeWidth = 6,
    buff = MED_SMALL_BUFF,
    tipLength = 0.35,
    maxTipLengthToLengthRatio = 0.25,
    maxStrokeWidthToLengthRatio = 5,
    pathArc = 0,
    tipShape,
    tipShapeEnd,
    tipShapeStart,
    tipStyle = {},
    ...style
  } = o;
  const [s, e] = ends(start, end);
  const endShape = tipShapeEnd ?? tipShape;
  const plain =
    pathArc === 0 && endShape === undefined && tipShapeStart === undefined && Object.keys(tipStyle).length === 0;
  let m: T;
  if (plain) {
    const options = { color, strokeWidth, buff, tipLength, maxTipLengthToLengthRatio, maxStrokeWidthToLengthRatio };
    m = make(double ? engine.doubleArrow(s, e, options) : engine.arrow(s, e, options));
    const endTip = child(m, 0, (h) => new ArrowTipMobject(h));
    if (endTip) m.assignTipAttr(endTip, false);
    const back = double ? child(m, -1, (h) => new ArrowTipMobject(h)) : undefined;
    if (back) m.assignTipAttr(back, true);
  } else {
    m = make(engine.line(s, e, buff, pathArc));
    m.setColor(color).setStroke({ width: strokeWidth });
  }
  m.tipLength = tipLength;
  m.tipStyle = tipStyle;
  m.maxTipLengthToLengthRatio = maxTipLengthToLengthRatio;
  m.maxStrokeWidthToLengthRatio = maxStrokeWidthToLengthRatio;
  m.initialStrokeWidth = strokeWidth;
  if (!plain) {
    m.addTip(endShape === undefined ? {} : { tipShape: endShape });
    if (double) m.addTip({ atStart: true, ...(tipShapeStart === undefined ? {} : { tipShape: tipShapeStart }) });
    // Manim sets the width from the length with the tips on; a DoubleArrow sets it again in
    // `Arrow.scale`, from the shaft between its tips.
    const ps = m.getPoints();
    const length = double ? norm(sub(ps.at(-1) ?? ORIGIN, ps[0] ?? ORIGIN)) : m.getLength();
    setOwnStrokeWidth(m, Math.min(strokeWidth, maxStrokeWidthToLengthRatio * length));
  }
  return styled(m, style);
}

/** An arrow from `start` to `end` (Manim `Arrow`). `pathArc` bends it; `tipShape` sets the tip. */
export function Arrow(
  start: Point | Mobject = LEFT,
  end: Point | Mobject = RIGHT,
  opts: ArrowSettings = {},
): ArrowMobject {
  return makeArrow(start, end, opts, (h) => new ArrowMobject(h), false);
}
/** An arrow with a tip at both ends (Manim `DoubleArrow`): `tipShapeStart` and `tipShapeEnd`. */
export function DoubleArrow(
  start: Point | Mobject = LEFT,
  end: Point | Mobject = RIGHT,
  opts: ArrowSettings = {},
): ArrowMobject {
  return makeArrow(start, end, opts, (h) => new ArrowMobject(h), true);
}

/** An arrow from the origin: Manim's `Vector`. */
export class VectorMobject extends ArrowMobject {
  /** The coordinates of the end as a column (Manim `coordinate_label`), next to the end. A
   * `MathTex` matrix, not Manim's `Matrix`. */
  coordinateLabel(opts: { integerLabels?: boolean; nDim?: number; color?: Color } = {}): MathTexMobject {
    const { integerLabels = true, nDim = 2, color } = opts;
    const end = this.getEnd();
    const values = end.slice(0, nDim).map((v) => (integerLabels ? Math.round(v) : v));
    const label = MathTex(`\\begin{bmatrix} ${values.map((v) => String(v)).join(" \\\\ ")} \\end{bmatrix}`);
    label.scale(1 - 0.2);
    const shift =
      end[0] >= 0
        ? sub(end, add(label.getLeft(), mul(LEFT, MED_SMALL_BUFF)))
        : sub(end, add(label.getRight(), mul(RIGHT, MED_SMALL_BUFF)));
    label.shift(shift);
    if (color !== undefined) label.setColor(color);
    return label;
  }
}
/** An arrow from the origin to `direction`, with no gaps (Manim `Vector`). */
export function Vector(direction: Point = RIGHT, opts: ArrowSettings = {}): VectorMobject {
  return makeArrow(ORIGIN, direction, { buff: 0, ...opts }, (h) => new VectorMobject(h), false);
}

/** An angle mark between two lines: Manim's `Angle`. */
export class AngleMobject extends Mobject {
  lines: readonly [Mobject, Mobject] | undefined;
  /** The angle in radians (Manim `angle_value`). */
  angleValue = 0;

  override copy(): AngleMobject {
    const c = new AngleMobject(raw(this).copy());
    c.lines = this.lines;
    c.angleValue = this.angleValue;
    return c;
  }
  /** The two lines (Manim `get_lines`). */
  getLines(): Mobject {
    return VGroup(this.lines ?? []);
  }
  /** The angle in radians, or in degrees with `degrees` (Manim `get_value`). */
  getValue(opts: { degrees?: boolean } = {}): number {
    return opts.degrees === true ? this.angleValue / DEGREES : this.angleValue;
  }
  /** The angle at `B` from `A` to `C` (Manim `Angle.from_three_points`). */
  fromThreePoints(A: Point, B: Point, C: Point, opts: AngleOptions = {}): AngleMobject {
    return Angle(Line(B, A), Line(B, C), opts);
  }
}

/** The options of Angle (Manim's keyword arguments). */
export type AngleOptions = StyleOptions & {
  radius?: number;
  /** The side of each line from the intersection: 1 toward its end, -1 toward its start. */
  quadrant?: readonly [number, number];
  otherAngle?: boolean;
  dot?: boolean;
  dotRadius?: number;
  dotDistance?: number;
  dotColor?: Color;
  elbow?: boolean;
};

/** An arc (or with `elbow`, a right-angle mark) between two lines (Manim `Angle`). */
export function Angle(line1: Mobject, line2: Mobject, opts: AngleOptions = {}): AngleMobject {
  const {
    radius,
    quadrant = [1, 1],
    otherAngle = false,
    dot: withDot = false,
    dotRadius,
    dotDistance = 0.55,
    dotColor = WHITE,
    elbow = false,
    ...style
  } = opts;
  const m = styled(new AngleMobject(pathNode([])), style);
  m.lines = [line1, line2];
  const inter = lineIntersection([line1.getStart(), line1.getEnd()], [line2.getStart(), line2.getEnd()]);
  if (inter === undefined) return m;
  const dist = (l: Mobject, q: number): number => norm(sub(q === 1 ? l.getEnd() : l.getStart(), inter));
  const nearest = Math.min(dist(line1, quadrant[0]), dist(line2, quadrant[1]));
  const r = radius ?? (nearest < 0.6 ? (2 / 3) * nearest : 0.4);
  const a1 = add(inter, mul(line1.getUnitVector(), quadrant[0] * r));
  const a2 = add(inter, mul(line2.getUnitVector(), quadrant[1] * r));
  if (elbow) {
    const middle = add(
      add(inter, mul(line1.getUnitVector(), quadrant[0] * r)),
      mul(line2.getUnitVector(), quadrant[1] * r),
    );
    m.setPoints(corners([a1, middle, a2]));
    return m;
  }
  const [t1, t2] = [angleOf(sub(a1, inter)), angleOf(sub(a2, inter))];
  const value = otherAngle ? (t2 < t1 ? t2 - t1 : -TAU + (t2 - t1)) : t2 > t1 ? t2 - t1 : TAU - (t1 - t2);
  m.angleValue = value;
  const arc = Arc({ radius: r, angle: value, startAngle: t1, arcCenter: inter });
  m.setPoints(arc.getPoints());
  if (withDot) {
    const toward = unit(sub(arc.getCenter(), inter));
    const d = Dot(ORIGIN, { radius: dotRadius ?? r / 10, color: dotColor });
    m.add(d.moveTo(add(inter, mul(toward, r * dotDistance))));
  }
  return m;
}
/** The angle at `B` from `A` to `C` (Manim `Angle.from_three_points`). */
Angle.fromThreePoints = (A: Point, B: Point, C: Point, opts: AngleOptions = {}): AngleMobject =>
  Angle(Line(B, A), Line(B, C), opts);

/** A right-angle mark between two lines (Manim `RightAngle`): an elbow of side `length`. */
export function RightAngle(
  line1: Mobject,
  line2: Mobject,
  opts: Omit<AngleOptions, "radius" | "elbow"> & { length?: number } = {},
): AngleMobject {
  const { length, ...rest } = opts;
  return Angle(line1, line2, { ...rest, ...(length === undefined ? {} : { radius: length }), elbow: true });
}

// --- polygrams -------------------------------------------------------------------------

/** A path of closed polygons: Manim's `Polygram`, `Polygon`, `Rectangle`, … */
export class PolygramMobject extends Mobject {
  override copy(): PolygramMobject {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- every subclass takes one handle
    const make = this.constructor as new (h: RawMobject) => PolygramMobject;
    return new make(raw(this).copy());
  }
  /** The first point of each curve (Manim `get_vertices`). */
  getVertices(): Point[] {
    return cubics(this.getPoints()).map((c) => c[0]);
  }
  /** The vertices of each closed polygon (Manim `get_vertex_groups`). */
  getVertexGroups(): Point[][] {
    const groups: Point[][] = [];
    let group: Point[] = [];
    for (const c of cubics(this.getPoints())) {
      group.push(c[0]);
      if (same(c[3], group[0] ?? c[3], 1e-6)) {
        groups.push(group);
        group = [];
      }
    }
    return groups;
  }
  /** Rounds each corner with an arc of `radius` (or each radius of a list, in turn) (Manim
   * `round_corners`). */
  roundCorners(
    opts: {
      radius?: number | readonly number[];
      evenlyDistributeAnchors?: boolean;
      componentsPerRoundedCorner?: number;
    } = {},
  ): this {
    const { radius = 0.5, evenlyDistributeAnchors = false, componentsPerRoundedCorner = 2 } = opts;
    if (radius === 0) return this;
    const out: Point[] = [];
    for (const group of this.getVertexGroups()) {
      const n = group.length;
      const radii =
        typeof radius === "number" ? group.map(() => radius) : group.map((_, i) => radius[i % radius.length] ?? 0);
      const arcs = group.map((_, i) => {
        const [v1, v2, v3] = [group[i], group[(i + 1) % n], group[(i + 2) % n]];
        if (!v1 || !v2 || !v3) return ArcBetweenPoints(ORIGIN, ORIGIN, { angle: 0 });
        const [d1, d2] = [sub(v2, v1), sub(v3, v2)];
        const r = radii[i] ?? 0;
        let angle = Math.acos(Math.max(-1, Math.min(1, dot(unit(d1), unit(d2))))) * Math.sign(r);
        const maxCut = Math.min(norm(d1), norm(d2)) / 2;
        const cut = Math.max(-maxCut, Math.min(maxCut, r * Math.tan(angle / 2)));
        angle *= Math.sign(cross(d1, d2));
        return ArcBetweenPoints(sub(v2, mul(unit(d1), cut)), add(v2, mul(unit(d2), cut)), {
          angle,
          numComponents: componentsPerRoundedCorner,
        });
      });
      const real = arcs.filter((a) => a.getPoints().length > 4);
      const average =
        real.length > 0
          ? real.reduce((s, a) => s + arcLength(a.getPoints()), 0) /
            (real.reduce((s, a) => s + a.getPoints().length, 0) / 4)
          : 1;
      const ordered = [arcs.at(-1), ...arcs.slice(0, -1)].filter((a) => a !== undefined);
      ordered.forEach((a1, i) => {
        const a2 = ordered[(i + 1) % ordered.length] ?? a1;
        out.push(...a1.getPoints());
        const [from, to] = [a1.getEnd(), a2.getStart()];
        const k = evenlyDistributeAnchors ? Math.max(1, Math.ceil(norm(sub(to, from)) / average) + 1) : 1;
        for (let j = 0; j < k; j++) out.push(...straight(lerp(from, to, j / k), lerp(from, to, (j + 1) / k)));
      });
    }
    return this.setPoints(out);
  }
}

function closedRing(vs: readonly Point[]): Point[] {
  const first = vs[0];
  return first === undefined ? [] : corners([...vs, first]);
}

/** Closed polygons, one for each list of vertices (Manim `Polygram`): `Polygram(group1, group2, opts)`. */
export function Polygram(...args: (readonly Point[] | StyleOptions)[]): PolygramMobject {
  const [groups, style] = split<readonly Point[], StyleOptions>(args);
  const first = groups[0] ?? [];
  const m = new PolygramMobject(engine.polygon([...first]));
  if (groups.length > 1) m.setPoints(groups.flatMap(closedRing));
  return styled(m, { color: BLUE, ...style });
}
/** `Polygon(...vertices, opts)`: the vertices are points or arrays of points. */
export function Polygon(...args: (Points | StyleOptions)[]): PolygramMobject {
  const [vertices, style] = split<Points, StyleOptions>(args);
  return styled(new PolygramMobject(engine.polygon(flatPoints(vertices))), { color: BLUE, ...style });
}
/** The vertex groups of a regular star polygon {numVertices/density} (Manim `RegularPolygram`). */
function regularGroups(numVertices: number, density: number, radius: number, startAngle?: number): Point[][] {
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const gons = gcd(numVertices, density);
  const n = numVertices / gons;
  const d = density / gons;
  const gen = (start?: number): [Point[], number] => {
    const [vs, s] = regularVertices(n, radius, start);
    const out: Point[] = [];
    let i = 0;
    do {
      out.push(vs[i] ?? ORIGIN);
      i = (i + d) % n;
    } while (i !== 0);
    return [out, s];
  };
  const [first, s0] = gen(startAngle);
  const groups = [first];
  for (let i = 1; i < gons; i++) groups.push(gen(s0 + ((i / gons) * TAU) / n)[0]);
  return groups;
}
/** The options of RegularPolygram (Manim's keyword arguments). */
export type RegularPolygramOptions = StyleOptions & { density?: number; radius?: number; startAngle?: number };
/** A regular star polygon {numVertices/density} (Manim `RegularPolygram`). */
export function RegularPolygram(numVertices: number, opts: RegularPolygramOptions = {}): PolygramMobject {
  const { density = 2, radius = 1, startAngle, ...style } = opts;
  return Polygram(...regularGroups(numVertices, density, radius, startAngle), style);
}
export function RegularPolygon(
  n = 6,
  opts: StyleOptions & { radius?: number; startAngle?: number } = {},
): PolygramMobject {
  const { radius, startAngle, ...style } = opts;
  const m = new PolygramMobject(engine.regularPolygon(n));
  if (radius !== undefined || startAngle !== undefined) {
    m.setPoints(closedRing(regularVertices(n, radius ?? 1, startAngle)[0]));
  }
  return styled(m, { color: BLUE, ...style });
}
export function Triangle(opts: StyleOptions & { radius?: number; startAngle?: number } = {}): PolygramMobject {
  const { radius, startAngle, ...style } = opts;
  const m = new PolygramMobject(engine.triangle());
  if (radius !== undefined || startAngle !== undefined) {
    m.setPoints(closedRing(regularVertices(3, radius ?? 1, startAngle)[0]));
  }
  return styled(m, { color: BLUE, ...style });
}
/** The options of Star (Manim's keyword arguments). */
export type StarOptions = StyleOptions & {
  outerRadius?: number;
  innerRadius?: number;
  density?: number;
  startAngle?: number;
};
/** A star of `n` points (Manim `Star`). Without `innerRadius`, `density` sets it: 2 makes the
 * lines of a pentagram. */
export function Star(n = 5, opts: StarOptions = {}): PolygramMobject {
  const { outerRadius = 1, innerRadius, density = 2, startAngle = TAU / 4, ...style } = opts;
  const innerAngle = TAU / (2 * n);
  let inner = innerRadius;
  if (inner === undefined) {
    if (density <= 0 || density >= n / 2) wrong("Star", `density ${String(density)} does not fit ${String(n)} points`);
    const outerAngle = (TAU * density) / n;
    const inverseX = 1 - Math.tan(innerAngle) * ((Math.cos(outerAngle) - 1) / Math.sin(outerAngle));
    inner = outerRadius / (Math.cos(innerAngle) * inverseX);
  }
  const [outs, s] = regularVertices(n, outerRadius, startAngle);
  const [ins] = regularVertices(n, inner, s + innerAngle);
  const m = new PolygramMobject(engine.star(n, outerRadius));
  m.setPoints(closedRing(outs.flatMap((o, i) => [o, ins[i] ?? o])));
  return styled(m, { color: BLUE, ...style });
}

/** The options of Rectangle (Manim's keyword arguments). */
export type RectangleOptions = StyleOptions & {
  width?: number;
  height?: number;
  /** Vertical grid lines this far apart. */
  gridXstep?: number;
  /** Horizontal grid lines this far apart. */
  gridYstep?: number;
};
function addGrid(m: Mobject, width: number, height: number, o: RectangleOptions): void {
  const { gridXstep, gridYstep, color } = o;
  const corner: Point = [-width / 2, height / 2];
  const lines = VGroup();
  const style = color === undefined ? {} : { color };
  if (gridXstep) {
    const step = Math.abs(gridXstep);
    const xs = Array.from({ length: Math.max(0, Math.trunc(width / step) - 1) }, (_, i) => (i + 1) * step);
    lines.add(VGroup(xs.map((x) => Line(add(corner, [x, 0]), add(corner, [x, -height]), style))));
  }
  if (gridYstep) {
    const step = Math.abs(gridYstep);
    const ys = Array.from({ length: Math.max(0, Math.trunc(height / step) - 1) }, (_, i) => (i + 1) * step);
    lines.add(VGroup(ys.map((y) => Line(add(corner, [0, -y]), add(corner, [width, -y]), style))));
  }
  if (lines.length > 0) m.add(lines);
}
export function Rectangle(opts: RectangleOptions = {}): PolygramMobject {
  const { width = 4, height = 2, gridXstep, gridYstep, ...style } = opts;
  const m = styled(new PolygramMobject(engine.rectangle(width, height)), style);
  addGrid(m, width, height, {
    ...(gridXstep === undefined ? {} : { gridXstep }),
    ...(gridYstep === undefined ? {} : { gridYstep }),
    ...style,
  });
  return m;
}
/** A rectangle with round corners (Manim `RoundedRectangle`). A list of radii rounds the
 * corners in turn. */
export function RoundedRectangle(
  opts: Omit<RectangleOptions, "gridXstep" | "gridYstep"> & { cornerRadius?: number | readonly number[] } = {},
): PolygramMobject {
  const { width = 4, height = 2, cornerRadius = 0.5, ...style } = opts;
  if (typeof cornerRadius === "number") {
    return styled(new PolygramMobject(engine.roundedRectangle(width, height, cornerRadius)), style);
  }
  return Rectangle({ width, height, ...style }).roundCorners({ radius: cornerRadius });
}

/** A square: Manim's `Square`, with `sideLength`. */
export class SquareMobject extends PolygramMobject {
  /** The length of a side (Manim `side_length`); setting it scales the square. */
  get sideLength(): number {
    const [a, b] = this.getVertices();
    return a && b ? norm(sub(a, b)) : 0;
  }
  set sideLength(value: number) {
    this.scale(value / this.sideLength);
  }
}
export function Square(opts: Omit<RectangleOptions, "width" | "height"> & { sideLength?: number } = {}): SquareMobject {
  const { sideLength = 2, gridXstep, gridYstep, ...style } = opts;
  const m = styled(new SquareMobject(engine.square(sideLength)), style);
  addGrid(m, sideLength, sideLength, {
    ...(gridXstep === undefined ? {} : { gridXstep }),
    ...(gridYstep === undefined ? {} : { gridYstep }),
    ...style,
  });
  return m;
}

/** The signed area of a closed path's anchors: positive when counter-clockwise. */
function signedArea(controlPoints: readonly Point[]): number {
  return cubics(controlPoints).reduce((s, c) => s + cross(c[0], c[3]) / 2, 0);
}
/** The control points backwards. */
function reversedPath(controlPoints: readonly Point[]): Point[] {
  return controlPoints.toReversed();
}

/** `mainShape` with holes in the shapes of `mobjects` (Manim `Cutout`). */
export function Cutout(mainShape: Mobject, ...args: (Mobject | StyleOptions)[]): Mobject {
  const [holes, style] = split<Mobject, StyleOptions>(args);
  const main = mainShape.getPoints();
  const ccw = signedArea(main) > 0;
  const ps = [...main];
  for (const h of holes) {
    const own = h.getPoints();
    ps.push(...(signedArea(own) > 0 === ccw ? reversedPath(own) : own));
  }
  return styled(wrap(pathNode(ps)), style);
}

/** The convex hull of the points, counter-clockwise (Manim `ConvexHull`). */
export function ConvexHull(...args: (Points | (StyleOptions & { tolerance?: number }))[]): PolygramMobject {
  const [items, o = {}] = split<Points, StyleOptions & { tolerance?: number }>(args);
  const { tolerance = 1e-5, ...style } = o;
  const ps = flatPoints(items).toSorted((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: readonly Point[]): Point[] => {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length >= 2) {
        const [a, b] = [out.at(-2), out.at(-1)];
        if (!a || !b || cross(sub(b, a), sub(p, a)) > tolerance) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  const hull = [...half(ps), ...half([...ps].toReversed())];
  if (hull.length < 3) return wrong("ConvexHull", "the points need a hull with at least 3 vertices");
  return Polygon(hull, style);
}

// --- shape matchers --------------------------------------------------------------------

type Buff = number | readonly [number, number];
function boundsOf(ms: readonly Mobject[]): [Point, Point] {
  const all = ms.map((m) => m.bounds()).filter((b) => b !== undefined);
  if (all.length === 0) return [ORIGIN, ORIGIN];
  return [
    [Math.min(...all.map((b) => b[0][0])), Math.min(...all.map((b) => b[0][1]))],
    [Math.max(...all.map((b) => b[1][0])), Math.max(...all.map((b) => b[1][1]))],
  ];
}
/** The control points of a box around `ms`, `buff` out, with round corners of `cornerRadius`. */
function boxAround(ms: readonly Mobject[], buff: Buff, cornerRadius: number): Point[] {
  const [bx, by] = typeof buff === "number" ? [buff, buff] : buff;
  const [lo, hi] = boundsOf(ms);
  const [w, h] = [hi[0] - lo[0] + 2 * bx, hi[1] - lo[1] + 2 * by];
  const box = cornerRadius > 0 ? engine.roundedRectangle(w, h, cornerRadius) : engine.rectangle(w, h);
  box.moveTo(lerp(lo, hi, 0.5));
  return box.getPoints();
}

/** A box around one or more mobjects (Manim `SurroundingRectangle`): `SurroundingRectangle(a, b, opts)`. */
export function SurroundingRectangle(
  ...args: (Mobject | (StyleOptions & { buff?: Buff; cornerRadius?: number }))[]
): PolygramMobject {
  const [ms, o = {}] = split<Mobject, StyleOptions & { buff?: Buff; cornerRadius?: number }>(args);
  const { color = PURE_YELLOW, buff = SMALL_BUFF, cornerRadius = 0, ...style } = o;
  const first = ms[0] ?? wrong("SurroundingRectangle", "give at least one Mobject");
  const m = new PolygramMobject(engine.surroundingRectangle(raw(first), color, 0));
  m.setPoints(boxAround(ms, buff, cornerRadius));
  return styled(m, style);
}

/** A filled box behind mobjects: Manim's `BackgroundRectangle`. */
export class BackgroundRectangleMobject extends PolygramMobject {
  originalFillOpacity = 0.75;
  override copy(): BackgroundRectangleMobject {
    const c = new BackgroundRectangleMobject(raw(this).copy());
    c.originalFillOpacity = this.originalFillOpacity;
    return c;
  }
  /** Sets the fill opacity to `b` times the first one (Manim's `pointwise_become_partial`,
   * which `Create` uses). */
  override pointwiseBecomePartial(mobject: Mobject, a: number, b: number): this {
    return this.setFill({ opacity: b * this.originalFillOpacity });
  }
  /** A black fill of `fillOpacity` and no stroke (Manim `set_style`); other options are ignored. */
  override setStyle(fillOpacity?: number | (StyleSettings & { family?: boolean })): this {
    const opacity = typeof fillOpacity === "object" ? fillOpacity.fillOpacity : fillOpacity;
    return this.setStroke(BLACK, { width: 0 }).setFill(BLACK, { opacity: opacity ?? this.getFillOpacity() });
  }
}
/** A filled box behind one or more mobjects (Manim `BackgroundRectangle`), black by default. */
export function BackgroundRectangle(
  ...args: (Mobject | (StyleOptions & { buff?: Buff; cornerRadius?: number }))[]
): BackgroundRectangleMobject {
  const [ms, o = {}] = split<Mobject, StyleOptions & { buff?: Buff; cornerRadius?: number }>(args);
  const {
    color = BLACK,
    fillOpacity = 0.75,
    buff = 0,
    cornerRadius = 0,
    strokeWidth = 0,
    strokeOpacity = 0,
    ...style
  } = o;
  const first = ms[0] ?? wrong("BackgroundRectangle", "give at least one Mobject");
  const m = new BackgroundRectangleMobject(engine.backgroundRectangle(raw(first), color, fillOpacity, 0));
  m.setPoints(boxAround(ms, buff, cornerRadius));
  m.originalFillOpacity = fillOpacity;
  styled(m, { strokeWidth, strokeOpacity, ...style });
  return m;
}

/** Two crossed lines over `mobject` (Manim `Cross`). */
export function Cross(mobject?: Mobject, opts: StyleOptions & { scaleFactor?: number } = {}): Mobject {
  const { strokeColor = RED, strokeWidth = 6, scaleFactor = 1, ...style } = opts;
  const g = VGroup(Line(add(UP, LEFT), add(DOWN, RIGHT)), Line(add(UP, RIGHT), add(DOWN, LEFT)));
  styled(g, style);
  if (mobject !== undefined) g.replace(mobject, { stretch: true });
  return g.scale(scaleFactor).setStroke(strokeColor, { width: strokeWidth });
}

/** A line under `mobject`, as wide as it (Manim `Underline`). */
export function Underline(mobject: Mobject, opts: LineOptions = {}): LineMobject {
  const { buff = SMALL_BUFF, ...rest } = opts;
  const line = Line(LEFT, RIGHT, { buff, ...rest });
  line.scaleToFitWidth(mobject.width);
  return line.nextTo(mobject, DOWN, { buff });
}

// --- labels ----------------------------------------------------------------------------

/** The options of a label's text, box and frame (Manim `label_config`, `box_config`, `frame_config`). */
export interface LabelOptions {
  labelConfig?: { color?: Color; fontSize?: number };
  boxConfig?: StyleOptions & { buff?: number };
  frameConfig?: StyleOptions & { buff?: number };
}

/** A label on a box with a frame (Manim `Label`): a string becomes a `MathTex`. Its
 * submobjects are the box, the label and the frame. */
export function Label(label: string | Mobject, opts: LabelOptions = {}): Mobject {
  const { color = WHITE, fontSize = 48 } = opts.labelConfig ?? {};
  const text = typeof label === "string" ? MathTex(label, { color, fontSize }) : label;
  const { buff: boxBuff = 0.05, fillOpacity = 1, strokeWidth = 0.5, ...box } = opts.boxConfig ?? {};
  const {
    buff: frameBuff = 0.05,
    color: frameColor = WHITE,
    strokeWidth: frameWidth = 0.5,
    ...frame
  } = opts.frameConfig ?? {};
  return VGroup(
    BackgroundRectangle(text, { buff: boxBuff, fillOpacity, strokeWidth, ...box }),
    text,
    SurroundingRectangle(text, { buff: frameBuff, color: frameColor, strokeWidth: frameWidth, ...frame }),
  );
}

/** The options of LabeledLine and LabeledArrow (Manim's keyword arguments). */
export type LabeledLineOptions = ArrowSettings &
  LabelOptions & {
    /** Where the label sits, as a share of the line from its start. */
    labelPosition?: number;
    start?: Point | Mobject;
    end?: Point | Mobject;
  };

function labelOptions(o: LabelOptions): LabelOptions {
  return {
    ...(o.labelConfig === undefined ? {} : { labelConfig: o.labelConfig }),
    ...(o.boxConfig === undefined ? {} : { boxConfig: o.boxConfig }),
    ...(o.frameConfig === undefined ? {} : { frameConfig: o.frameConfig }),
  };
}
function putLabel<T extends Mobject>(line: T, label: string | Mobject, position: number, o: LabelOptions): T {
  const l = Label(label, labelOptions(o));
  l.moveTo(lerp(line.getStart(), line.getEnd(), position));
  return line.add(l);
}
/** A line with a label (Manim `LabeledLine`): `LabeledLine("x", { start, end, labelPosition })`. */
export function LabeledLine(label: string | Mobject, opts: LabeledLineOptions = {}): LineMobject {
  const {
    labelPosition = 0.5,
    labelConfig: _l,
    boxConfig: _b,
    frameConfig: _f,
    start = LEFT,
    end = RIGHT,
    ...rest
  } = opts;
  return putLabel(Line(start, end, rest), label, labelPosition, opts);
}
/** An arrow with a label (Manim `LabeledArrow`). */
export function LabeledArrow(label: string | Mobject, opts: LabeledLineOptions = {}): ArrowMobject {
  const {
    labelPosition = 0.5,
    labelConfig: _l,
    boxConfig: _b,
    frameConfig: _f,
    start = LEFT,
    end = RIGHT,
    ...rest
  } = opts;
  return putLabel(Arrow(start, end, rest), label, labelPosition, opts);
}

/** The pole of inaccessibility of rings (the inside point farthest from the edges), to
 * `precision` (Manim's `polylabel`). */
function polylabel(shape: readonly (readonly Point[])[], precision: number): Point {
  const outer = shape[0] ?? [];
  const xs = outer.map((p) => p[0]);
  const ys = outer.map((p) => p[1]);
  const [minX, minY, maxX, maxY] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const distance = (p: Point): number => {
    let within = false;
    let best = Infinity;
    for (const ring of shape) {
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length] ?? a;
        if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0])
          within = !within;
        const ab = sub(b, a);
        const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1)));
        best = Math.min(best, norm(sub(p, add(a, mul(ab, t)))));
      });
    }
    return (within ? 1 : -1) * best;
  };
  type Cell = { c: Point; h: number; d: number; max: number };
  const cell = (c: Point, h: number): Cell => {
    const d = distance(c);
    return { c, h, d, max: d + h * Math.SQRT2 };
  };
  const size = Math.min(maxX - minX, maxY - minY);
  if (size === 0) return [minX, minY];
  let h = size / 2;
  const queue: Cell[] = [];
  for (let x = minX; x < maxX; x += size) for (let y = minY; y < maxY; y += size) queue.push(cell([x + h, y + h], h));
  let best = cell([(minX + maxX) / 2, (minY + maxY) / 2], 0);
  while (queue.length > 0) {
    queue.sort((a, b) => a.max - b.max);
    const c = queue.pop();
    if (c === undefined) break;
    if (c.d > best.d) best = c;
    if (c.max - best.d <= precision) continue;
    h = c.h / 2;
    for (const [dx, dy] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ] as const)
      queue.push(cell([c.c[0] + dx * h, c.c[1] + dy * h], h));
  }
  return best.c;
}

/** A polygram with a label at its pole of inaccessibility (Manim `LabeledPolygram`):
 * `LabeledPolygram(group1, group2, { label })`. */
export function LabeledPolygram(
  ...args: (readonly Point[] | (StyleOptions & LabelOptions & { label: string | Mobject; precision?: number }))[]
): PolygramMobject {
  const [groups, o] = split<
    readonly Point[],
    StyleOptions & LabelOptions & { label: string | Mobject; precision?: number }
  >(args);
  if (o === undefined)
    return wrong("LabeledPolygram", "the options need a label", "LabeledPolygram(vertices, { label })");
  const { label, precision = 0.01, labelConfig: _l, boxConfig: _b, frameConfig: _f, ...style } = o;
  const m = Polygram(...groups, style);
  const l = Label(label, labelOptions(o));
  l.moveTo(polylabel(groups, precision));
  return m.add(l);
}

// --- boolean operations ----------------------------------------------------------------

/** A closed loop of cubic curves. */
type Loop = Cubic[];
function lineCubic(a: Point, b: Point): Cubic {
  return [a, lerp(a, b, 1 / 3), lerp(a, b, 2 / 3), b];
}
function reversed(c: Cubic): Cubic {
  return [c[3], c[2], c[1], c[0]];
}
/** The loops of the family of `m`, each closed with a straight piece as Skia closes a filled path. */
function loopsOf(m: Mobject): Loop[] {
  const out: Loop[] = [];
  const close = (loop: Cubic[]): void => {
    const [first, last] = [loop[0], loop.at(-1)];
    if (first === undefined || last === undefined) return;
    if (!same(last[3], first[0], 1e-6)) loop.push(lineCubic(last[3], first[0]));
    out.push(loop);
  };
  for (const member of m.getFamily()) {
    let loop: Cubic[] = [];
    for (const c of cubics(member.getPoints())) {
      if (c.every((p) => same(p, c[0], 0))) continue;
      const last = loop.at(-1);
      if (last !== undefined && !same(last[3], c[0], 1e-6)) {
        close(loop);
        loop = [];
      }
      loop.push(c);
    }
    close(loop);
  }
  return out;
}
/** The real roots of `a t² + b t + c`. */
function quadraticRoots(a: number, b: number, c: number): number[] {
  if (Math.abs(a) < 1e-12) return Math.abs(b) < 1e-12 ? [] : [-c / b];
  const d = b * b - 4 * a * c;
  if (d < 0) return [];
  const s = Math.sqrt(d);
  return [(-b - s) / (2 * a), (-b + s) / (2 * a)];
}
/** The parameter ranges of `c` where its `y` only rises or only falls. */
function yMonotonic(c: Cubic): [number, number][] {
  const [a, b, d] = [c[1][1] - c[0][1], c[2][1] - c[1][1], c[3][1] - c[2][1]];
  const roots = quadraticRoots(a - 2 * b + d, 2 * (b - a), a).filter((t) => t > 0 && t < 1);
  const ts = [0, ...roots.toSorted((x, y) => x - y), 1];
  return ts.slice(1).map((t, i): [number, number] => [ts[i] ?? 0, t]);
}
/** Non-zero inside test of `p` in the loops, as Skia and the renderer fill. */
function insideLoops(p: Point, loops: readonly Loop[]): boolean {
  let winding = 0;
  for (const loop of loops)
    for (const c of loop)
      for (const [t0, t1] of yMonotonic(c)) {
        const [y0, y1] = [cubicAt(c, t0)[1], cubicAt(c, t1)[1]];
        if (y0 > p[1] === y1 > p[1]) continue;
        let [lo, hi] = [t0, t1];
        for (let i = 0; i < 60; i++) {
          const mid = (lo + hi) / 2;
          if (cubicAt(c, mid)[1] > p[1] === y0 > p[1]) lo = mid;
          else hi = mid;
        }
        if (cubicAt(c, (lo + hi) / 2)[0] > p[0]) winding += y1 > y0 ? 1 : -1;
      }
  return winding !== 0;
}
function bezierDerivative(c: Cubic, t: number): Point {
  const u = 1 - t;
  const [a, b, d] = [sub(c[1], c[0]), sub(c[2], c[1]), sub(c[3], c[2])];
  return add(add(mul(a, 3 * u * u), mul(b, 6 * u * t)), mul(d, 3 * t * t));
}
function flat(c: Cubic): boolean {
  const v = sub(c[3], c[0]);
  const n = norm(v);
  const off = (q: Point): number => (n === 0 ? norm(sub(q, c[0])) : Math.abs(cross(v, sub(q, c[0]))) / n);
  return Math.max(off(c[1]), off(c[2])) < 1e-9;
}
function boxesMeet(a: Cubic, b: Cubic): boolean {
  for (const k of [0, 1] as const) {
    const [as, bs] = [a.map((p) => p[k]), b.map((p) => p[k])];
    if (Math.min(...as) > Math.max(...bs) + 1e-9 || Math.min(...bs) > Math.max(...as) + 1e-9) return false;
  }
  return true;
}
type Hit = { t: number; u: number; p: Point };
/** The crossings of two cubics: subdivision down to flat pieces, then Newton steps on the curves. */
function crossings(a: Cubic, b: Cubic): Hit[] {
  const rough: { t: number; u: number }[] = [];
  const go = (pa: Cubic, ta: [number, number], pb: Cubic, tb: [number, number], depth: number): void => {
    if (!boxesMeet(pa, pb)) return;
    const [fa, fb] = [flat(pa), flat(pb)];
    if ((fa && fb) || depth > 48) {
      const [r, s] = [sub(pa[3], pa[0]), sub(pb[3], pb[0])];
      const den = cross(r, s);
      if (Math.abs(den) <= 1e-12 * norm(r) * norm(s)) {
        // Two straight curves on one line cut each other at the ends of their common part.
        if (depth > 0 || Math.abs(cross(r, sub(pb[0], pa[0]))) > 1e-9 * norm(r)) return;
        const on = (q: Point, from: Point, v: Point): number => dot(sub(q, from), v) / dot(v, v);
        const commonEnds = [
          { t: on(pb[0], pa[0], r), u: 0 },
          { t: on(pb[3], pa[0], r), u: 1 },
          { t: 0, u: on(pa[0], pb[0], s) },
          { t: 1, u: on(pa[3], pb[0], s) },
        ];
        rough.push(...commonEnds.filter((h) => h.t >= 0 && h.t <= 1 && h.u >= 0 && h.u <= 1));
        return;
      }
      const t = cross(sub(pb[0], pa[0]), s) / den;
      const u = cross(sub(pb[0], pa[0]), r) / den;
      if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return;
      rough.push({ t: ta[0] + (ta[1] - ta[0]) * clip01(t), u: tb[0] + (tb[1] - tb[0]) * clip01(u) });
      return;
    }
    const halves = (c: Cubic, ts: [number, number], isFlat: boolean): [Cubic, [number, number]][] => {
      if (isFlat) return [[c, ts]];
      const half = (ts[0] + ts[1]) / 2;
      return [
        [cubicPart(c, 0, 0.5), [ts[0], half]],
        [cubicPart(c, 0.5, 1), [half, ts[1]]],
      ];
    };
    for (const [ca, ra] of halves(pa, ta, fa)) for (const [cb, rb] of halves(pb, tb, fb)) go(ca, ra, cb, rb, depth + 1);
  };
  go(a, [0, 1], b, [0, 1], 0);
  const hits: Hit[] = [];
  for (let { t, u } of rough) {
    for (let i = 0; i < 8; i++) {
      const f = sub(cubicAt(a, t), cubicAt(b, u));
      const [da, db] = [bezierDerivative(a, t), bezierDerivative(b, u)];
      const det = -cross(da, db);
      if (Math.abs(det) < 1e-14) break;
      const [nt, nu] = [clip01(t + cross(f, db) / det), clip01(u - cross(da, f) / det)];
      if (norm(sub(cubicAt(a, nt), cubicAt(b, nu))) > norm(f)) break;
      [t, u] = [nt, nu];
    }
    const p = lerp(cubicAt(a, t), cubicAt(b, u), 0.5);
    if (!hits.some((h) => same(h.p, p, 1e-7))) hits.push({ t, u, p });
  }
  return hits;
}
type Cut = { t: number; p: Point };
/** The pieces of `c` between its cuts; each cut point ends one piece and starts the next. */
function cutCubic(c: Cubic, cuts: readonly Cut[]): Cubic[] {
  const inner = cuts.filter((k) => k.t > 1e-9 && k.t < 1 - 1e-9).toSorted((x, y) => x.t - y.t);
  const stops: Cut[] = [{ t: 0, p: c[0] }];
  for (const k of inner) if (k.t - (stops.at(-1)?.t ?? 0) > 1e-9) stops.push(k);
  stops.push({ t: 1, p: c[3] });
  return stops.slice(1).map((end, i): Cubic => {
    const start = stops[i] ?? end;
    const part = cubicPart(c, start.t, end.t);
    return [start.p, part[1], part[2], end.p];
  });
}
/** The curves of both shapes, cut where they cross. */
function cutAll(la: readonly Loop[], lb: readonly Loop[]): [Cubic[], Cubic[]] {
  const [ca, cb] = [la.flat(), lb.flat()];
  const cutsA = ca.map((): Cut[] => []);
  const cutsB = cb.map((): Cut[] => []);
  ca.forEach((a, i) => {
    cb.forEach((b, j) => {
      for (const h of crossings(a, b)) {
        cutsA[i]?.push({ t: h.t, p: h.p });
        cutsB[j]?.push({ t: h.u, p: h.p });
      }
    });
  });
  return [ca.flatMap((c, i) => cutCubic(c, cutsA[i] ?? [])), cb.flatMap((c, i) => cutCubic(c, cutsB[i] ?? []))];
}
/** Where the curve heads at its start or end: the first handle that is not on the anchor. */
function heading(c: Cubic, atEnd: boolean): Point {
  const ds = atEnd
    ? [sub(c[3], c[2]), sub(c[3], c[1]), sub(c[3], c[0])]
    : [sub(c[1], c[0]), sub(c[2], c[0]), sub(c[3], c[0])];
  return ds.find((d) => norm(d) > 1e-12) ?? [1, 0];
}
/** The turn from heading `into` to heading `out`, counter-clockwise positive. */
function turnAngle(into: Point, out: Point): number {
  return Math.atan2(cross(into, out), dot(into, out));
}
/** Two straight pieces in a row on one line become one, as Skia writes them. */
function mergeLines(loop: Loop): Loop {
  const inLine = (a: Cubic, b: Cubic): boolean =>
    isStraight(a) && isStraight(b) && Math.abs(cross(unit(sub(a[3], a[0])), unit(sub(b[3], b[0])))) < 1e-9;
  const out: Cubic[] = [];
  for (const c of loop) {
    const last = out.at(-1);
    if (last !== undefined && inLine(last, c)) out[out.length - 1] = lineCubic(last[0], c[3]);
    else out.push(c);
  }
  const [first, last] = [out[0], out.at(-1)];
  if (out.length > 2 && first !== undefined && last !== undefined && inLine(last, first))
    return [lineCubic(last[0], first[3]), ...out.slice(1, -1)];
  return out;
}
/** The kept pieces, each with the result on its left, joined into closed loops. At a point
 * where loops touch, each loop takes the piece that turns most to the left, so the loops stay
 * apart. The outer loops turn counter-clockwise and the holes clockwise, so the even-odd fill
 * and the non-zero fill agree. */
function joinLoops(pieces: readonly Cubic[]): Point[] {
  const used = new Set<number>();
  const found: Loop[] = [];
  pieces.forEach((first, i) => {
    if (used.has(i)) return;
    used.add(i);
    const loop: Cubic[] = [first];
    for (;;) {
      const last = loop.at(-1) ?? first;
      const into = heading(last, true);
      let [best, bestTurn] = [-1, -Infinity];
      pieces.forEach((c, k) => {
        if (used.has(k) || !same(c[0], last[3], 1e-6)) return;
        const t = turnAngle(into, heading(c, false));
        if (t > bestTurn) [best, bestTurn] = [k, t];
      });
      const closing = same(first[0], last[3], 1e-6);
      if (closing && turnAngle(into, heading(first, false)) >= bestTurn) {
        loop[loop.length - 1] = [last[0], last[1], last[2], first[0]];
        break;
      }
      const next = pieces[best];
      if (next === undefined) break;
      used.add(best);
      loop.push([last[3], next[1], next[2], next[3]]);
    }
    found.push(mergeLines(loop));
  });
  return found.flat(2);
}
/** Whether a point is in the result, from whether it is in each shape. */
type Op = (inA: boolean, inB: boolean) => boolean;
/** The boundary of the result, as Skia's path operations make it: the curves of `a` and `b`
 * cut where they cross. A piece is kept when the result is on one side of it and not on the
 * other, and it is turned so that the result is on its left. A piece that both shapes have
 * is kept one time. */
function boolean(label: string, a: Mobject, b: Mobject, op: Op): Point[] {
  const [la, lb] = [loopsOf(a), loopsOf(b)];
  if (la.length === 0 || lb.length === 0) wrong(label, "each Mobject needs a closed path");
  const [pa, pb] = cutAll(la, lb);
  const kept: Cubic[] = [];
  for (const c of [...pa, ...pb]) {
    const p = cubicAt(c, 0.5);
    const left = mul(rotated(unit(bezierDerivative(c, 0.5)), PI / 2), 1e-6);
    const inResult = (q: Point): boolean => op(insideLoops(q, la), insideLoops(q, lb));
    const [onLeft, onRight] = [inResult(add(p, left)), inResult(sub(p, left))];
    if (onLeft === onRight) continue;
    const piece = onLeft ? c : reversed(c);
    const twin = (k: Cubic): boolean =>
      same(k[0], piece[0], 1e-7) && same(k[3], piece[3], 1e-7) && same(cubicAt(k, 0.5), p, 1e-7);
    if (!kept.some(twin)) kept.push(piece);
  }
  return joinLoops(kept);
}
function fold(label: string, ms: readonly Mobject[], op: Op, style: StyleOptions): Mobject {
  if (ms.length < 2) wrong(label, `${label} needs at least 2 Mobjects`);
  const [first, ...rest] = ms;
  let acc = first ?? wrong(label, "no Mobject");
  for (const m of rest) acc = wrap(pathNode(boolean(label, acc, m, op)));
  return styled(acc, style);
}
/** The area inside any of the mobjects (Manim `Union`): `Union(a, b, opts)`. */
export function Union(...args: (Mobject | StyleOptions)[]): Mobject {
  const [ms, style] = split<Mobject, StyleOptions>(args);
  return fold("Union", ms, (inA, inB) => inA || inB, style ?? {});
}
/** The area inside all the mobjects (Manim `Intersection`). */
export function Intersection(...args: (Mobject | StyleOptions)[]): Mobject {
  const [ms, style] = split<Mobject, StyleOptions>(args);
  return fold("Intersection", ms, (inA, inB) => inA && inB, style ?? {});
}
/** The area of `subject` outside `clip` (Manim `Difference`). */
export function Difference(subject: Mobject, clip: Mobject, opts: StyleOptions = {}): Mobject {
  return fold("Difference", [subject, clip], (inA, inB) => inA && !inB, opts);
}
/** The area inside one of the two, not both (Manim `Exclusion`). */
export function Exclusion(subject: Mobject, clip: Mobject, opts: StyleOptions = {}): Mobject {
  return fold("Exclusion", [subject, clip], (inA, inB) => inA !== inB, opts);
}

// --- function graphs -------------------------------------------------------------------

/** A scale of ParametricFunction: `m.LinearBase()` or `m.LogBase()` (Manim `scaling`). */
export interface Scaling {
  function(value: number): number;
}
/** `[min, max]` (step 0.01) or `[min, max, step]`. */
export type TRange = readonly [number, number] | readonly [number, number, number];

/** A curve: Manim's `ParametricFunction`. */
export class ParametricFunctionMobject extends Mobject {
  function: (t: number) => Point = () => ORIGIN;
  override copy(): ParametricFunctionMobject {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- every subclass takes one handle
    const make = this.constructor as new (h: RawMobject) => ParametricFunctionMobject;
    const c = new make(raw(this).copy());
    c.function = this.function;
    return c;
  }
  getFunction(): (t: number) => Point {
    return this.function;
  }
  getPointFromFunction(t: number): Point {
    return this.function(t);
  }
}

/** The options of ParametricFunction (Manim's keyword arguments). */
export type ParametricFunctionOptions = StyleOptions & {
  tRange?: TRange;
  scaling?: Scaling;
  dt?: number;
  /** Values of `t` where the curve breaks. */
  discontinuities?: readonly number[];
  useSmoothing?: boolean;
};

function samplePaths(
  f: (t: number) => Point,
  range: TRange,
  o: { scaling?: Scaling; dt?: number; discontinuities?: readonly number[]; useSmoothing?: boolean },
): Point[] {
  const [min, max, step = 0.01] = range;
  const { scaling, dt = 1e-8, discontinuities, useSmoothing = true } = o;
  const scale = (v: number): number => (scaling === undefined ? v : scaling.function(v));
  const cuts = (discontinuities ?? []).filter((t) => min <= t && t <= max);
  const edges = [min, max, ...cuts.map((t) => t - dt), ...cuts.map((t) => t + dt)].toSorted((a, b) => a - b);
  const lines: Point[][] = [];
  for (let i = 0; i + 1 < edges.length; i += 2) {
    const [t1, t2] = [edges[i] ?? min, edges[i + 1] ?? max];
    const ts: number[] = [];
    for (let t = t1; t < t2; t += step) ts.push(scale(t));
    ts.push(scale(t2));
    lines.push(ts.map(f));
  }
  return useSmoothing ? smoothPaths(lines) : lines.flatMap(corners);
}

/** The curve of `function(t)` for `t` in `tRange` (Manim `ParametricFunction`). */
export function ParametricFunction(
  fn: (t: number) => Point,
  opts: ParametricFunctionOptions = {},
): ParametricFunctionMobject {
  const { tRange = [0, 1], scaling, dt, discontinuities, useSmoothing, ...style } = opts;
  const m = new ParametricFunctionMobject(
    pathNode(
      samplePaths(fn, tRange, {
        ...(scaling === undefined ? {} : { scaling }),
        ...(dt === undefined ? {} : { dt }),
        ...(discontinuities === undefined ? {} : { discontinuities }),
        ...(useSmoothing === undefined ? {} : { useSmoothing }),
      }),
    ),
  );
  m.function = fn;
  return styled(m, style);
}

/** The graph of `y = function(x)`: Manim's `FunctionGraph`. */
export class FunctionGraphMobject extends Mobject {
  function: (x: number) => number = () => 0;
  override copy(): FunctionGraphMobject {
    const c = new FunctionGraphMobject(raw(this).copy());
    c.function = this.function;
    return c;
  }
  /** The function `x => y` (Manim `get_function`). */
  getFunction(): (x: number) => number {
    return this.function;
  }
  /** `[x, function(x)]` (Manim `get_point_from_function`). */
  getPointFromFunction(x: number): Point {
    return [x, this.function(x)];
  }
}
/** The graph of `function` over `xRange` (Manim `FunctionGraph`): the frame's width by default. */
export function FunctionGraph(
  fn: (x: number) => number,
  opts: Omit<ParametricFunctionOptions, "tRange"> & { xRange?: TRange } = {},
): FunctionGraphMobject {
  const {
    xRange = [-FRAME_WIDTH / 2, FRAME_WIDTH / 2],
    color = PURE_YELLOW,
    scaling,
    dt,
    discontinuities,
    useSmoothing,
    ...style
  } = opts;
  const f = (x: number): Point => [x, fn(x)];
  const m = new FunctionGraphMobject(
    pathNode(
      samplePaths(f, xRange, {
        ...(scaling === undefined ? {} : { scaling }),
        ...(dt === undefined ? {} : { dt }),
        ...(discontinuities === undefined ? {} : { discontinuities }),
        ...(useSmoothing === undefined ? {} : { useSmoothing }),
      }),
    ),
  );
  m.function = fn;
  return styled(m, { color, ...style });
}

/** The curves where `func(x, y) = 0` (Manim `ImplicitFunction`), found on a grid of
 * `2 ** minDepth` cells for each side (at most `maxQuads` cells). */
export function ImplicitFunction(
  func: (x: number, y: number) => number,
  opts: StyleOptions & {
    xRange?: readonly [number, number];
    yRange?: readonly [number, number];
    minDepth?: number;
    maxQuads?: number;
    useSmoothing?: boolean;
  } = {},
): Mobject {
  const {
    xRange = [-FRAME_WIDTH / 2, FRAME_WIDTH / 2],
    yRange = [-FRAME_HEIGHT / 2, FRAME_HEIGHT / 2],
    minDepth = 5,
    maxQuads = 1500,
    useSmoothing = true,
    ...style
  } = opts;
  const n = Math.max(2, Math.min(2 ** minDepth, Math.floor(Math.sqrt(maxQuads))));
  const [x0, x1] = xRange;
  const [y0, y1] = yRange;
  const px = (i: number): number => x0 + ((x1 - x0) * i) / n;
  const py = (j: number): number => y0 + ((y1 - y0) * j) / n;
  const v = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_unused, j) => func(px(i), py(j))));
  const value = (i: number, j: number): number => v[i]?.[j] ?? 0;
  // A point on each grid edge where the sign changes.
  const edgePoint = (edge: string): Point => {
    const [kind, si, sj] = edge.split(",");
    const [i, j] = [Number(si), Number(sj)];
    const [a, b]: [[number, number], [number, number]] =
      kind === "h"
        ? [
            [i, j],
            [i + 1, j],
          ]
        : [
            [i, j],
            [i, j + 1],
          ];
    const [fa, fb] = [value(...a), value(...b)];
    const t = fa === fb ? 0.5 : fa / (fa - fb);
    return [px(a[0] + (b[0] - a[0]) * t), py(a[1] + (b[1] - a[1]) * t)];
  };
  const links = new Map<string, string[]>();
  const link = (a: string, b: string): void => {
    links.set(a, [...(links.get(a) ?? []), b]);
    links.set(b, [...(links.get(b) ?? []), a]);
  };
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const s = [value(i, j), value(i + 1, j), value(i + 1, j + 1), value(i, j + 1)].map((x) => x > 0);
      const edges = [`h,${i},${j}`, `v,${i + 1},${j}`, `h,${i},${j + 1}`, `v,${i},${j}`];
      const crossing = edges.filter((_, k) => s[k] !== s[(k + 1) % 4]);
      if (crossing.length === 2) link(crossing[0] ?? "", crossing[1] ?? "");
      if (crossing.length === 4) {
        const center = func(px(i + 0.5), py(j + 0.5)) > 0;
        const [e0, e1, e2, e3] = edges;
        if (center === s[0]) {
          link(e0 ?? "", e1 ?? "");
          link(e2 ?? "", e3 ?? "");
        } else {
          link(e3 ?? "", e0 ?? "");
          link(e1 ?? "", e2 ?? "");
        }
      }
    }
  }
  const seen = new Set<string>();
  const lines: Point[][] = [];
  const walk = (from: string): string[] => {
    const out = [from];
    seen.add(from);
    let cur = from;
    for (;;) {
      const next = (links.get(cur) ?? []).find((k) => !seen.has(k));
      if (next === undefined) break;
      seen.add(next);
      out.push(next);
      cur = next;
    }
    return out;
  };
  const tails = [...links.keys()].filter((k) => (links.get(k) ?? []).length === 1);
  for (const k of [...tails, ...links.keys()]) {
    if (seen.has(k)) continue;
    const chain = walk(k);
    const closed = (links.get(chain.at(-1) ?? "") ?? []).includes(k) && chain.length > 2;
    const pts = chain.map(edgePoint);
    lines.push(closed ? [...pts, pts[0] ?? ORIGIN] : pts);
  }
  const ps = useSmoothing ? smoothPaths(lines) : lines.flatMap(corners);
  return styled(wrap(pathNode(ps)), style);
}
