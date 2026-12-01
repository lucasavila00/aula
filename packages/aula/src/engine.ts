// The engine's API in Manim CE's form (class names kept, snake_case names in
// camelCase, Manim's defaults, keyword arguments in one last options object), over the jco
// bindings of the WebAssembly component (engine/generated, from crates/aula-wasm/wit).
// Besides signatures and defaults it holds only what the design puts here: defineProject,
// defineChapter and the run functions, the `.animate` builder and the
// callback table (host.ts). index.ts exports it: the Manim names on the namespace `m`
// (manim.ts), defineProject and defineChapter.
import { getCallSites } from "node:util";

import { engine } from "./generated/aula.js";
import type {
  Animation as RawAnimation,
  Mobject as RawMobject,
  Rate as RawRate,
  RateName,
  Chapter as RawChapter,
  Screen,
  Theme,
  Tracker as RawTracker,
  ArrowOptions,
  NumberSettings,
} from "./generated/interfaces/aula-engine-engine.js";
import type {
  Color,
  Diagnostic,
  Location,
  Point,
  ChapterText as RawChapterText,
  ParagraphText as RawParagraphText,
} from "./generated/interfaces/aula-engine-types.js";
import { fault } from "./errors.ts";

export type { Instant, Screen, Shown } from "./generated/interfaces/aula-engine-engine.js";
import { register } from "./host.ts";
import { texGlyphs } from "./tex.ts";

export type { Color, Diagnostic, Location, Point };

// --- constants -------------------------------------------------------------------------

const C = engine.constants();
export const ORIGIN: Point = C.origin;
export const UP: Point = C.up;
export const DOWN: Point = C.down;
export const LEFT: Point = C.left;
export const RIGHT: Point = C.right;
export const UL: Point = C.ul;
export const UR: Point = C.ur;
export const DL: Point = C.dl;
export const DR: Point = C.dr;
export const FRAME_WIDTH: number = C.frameWidth;
export const FRAME_HEIGHT: number = C.frameHeight;
export const WHITE: Color = C.white;
export const BLACK: Color = C.black;
export const YELLOW: Color = C.yellow;
export const PI = Math.PI;
export const TAU = 2 * Math.PI;
export const DEGREES = Math.PI / 180;
export const SMALL_BUFF = 0.1;
export const MED_SMALL_BUFF = 0.25;
export const MED_LARGE_BUFF = 0.5;
export const LARGE_BUFF = 1;
export const BOLD = "BOLD";
export const NORMAL = "NORMAL";

export type { ArrowOptions, Theme };

/** A rate function (Manim `rate_func`): linear progress 0..1 to eased progress. */
export type RateFunc = (t: number) => number;

/** The built-in rate functions and their engine names: they run in the engine. */
const rateNames = new WeakMap<RateFunc, RateName>();

function builtin(name: RateName): RateFunc {
  const f = (t: number): number => engine.rateAt(name, t);
  rateNames.set(f, name);
  return f;
}

/** The engine's form of `f`: a built-in name, or a JS function in the callback table. */
function rateFunc(f: RateFunc): RawRate {
  const name = rateNames.get(f);
  return name === undefined ? { tag: "custom", val: register(f) } : { tag: "named", val: name };
}

export const linear: RateFunc = builtin("linear");
export const smooth: RateFunc = builtin("smooth");
export const rushInto: RateFunc = builtin("rush-into");
export const rushFrom: RateFunc = builtin("rush-from");
export const slowInto: RateFunc = builtin("slow-into");
export const doubleSmooth: RateFunc = builtin("double-smooth");
export const thereAndBack: RateFunc = builtin("there-and-back");
export const thereAndBackWithPause: RateFunc = builtin("there-and-back-with-pause");
export const easeInSine: RateFunc = builtin("ease-in-sine");
export const easeOutSine: RateFunc = builtin("ease-out-sine");
export const easeInOutSine: RateFunc = builtin("ease-in-out-sine");
export const easeInQuad: RateFunc = builtin("ease-in-quad");
export const easeOutQuad: RateFunc = builtin("ease-out-quad");
export const easeInOutQuad: RateFunc = builtin("ease-in-out-quad");
export const easeInCubic: RateFunc = builtin("ease-in-cubic");
export const easeOutCubic: RateFunc = builtin("ease-out-cubic");
export const easeInOutCubic: RateFunc = builtin("ease-in-out-cubic");
export const easeInQuart: RateFunc = builtin("ease-in-quart");
export const easeOutQuart: RateFunc = builtin("ease-out-quart");
export const easeInOutQuart: RateFunc = builtin("ease-in-out-quart");
export const easeInQuint: RateFunc = builtin("ease-in-quint");
export const easeOutQuint: RateFunc = builtin("ease-out-quint");
export const easeInOutQuint: RateFunc = builtin("ease-in-out-quint");
export const easeInExpo: RateFunc = builtin("ease-in-expo");
export const easeOutExpo: RateFunc = builtin("ease-out-expo");
export const easeInOutExpo: RateFunc = builtin("ease-in-out-expo");
export const easeInCirc: RateFunc = builtin("ease-in-circ");
export const easeOutCirc: RateFunc = builtin("ease-out-circ");
export const easeInOutCirc: RateFunc = builtin("ease-in-out-circ");
export const easeInBack: RateFunc = builtin("ease-in-back");
export const easeOutBack: RateFunc = builtin("ease-out-back");
export const easeInOutBack: RateFunc = builtin("ease-in-out-back");
export const easeInElastic: RateFunc = builtin("ease-in-elastic");
export const easeOutElastic: RateFunc = builtin("ease-out-elastic");
export const easeInOutElastic: RateFunc = builtin("ease-in-out-elastic");
export const easeInBounce: RateFunc = builtin("ease-in-bounce");
export const easeOutBounce: RateFunc = builtin("ease-out-bounce");
export const easeInOutBounce: RateFunc = builtin("ease-in-out-bounce");

// --- points ----------------------------------------------------------------------------

export function add(a: Point, b: Point): Point {
  return [a[0] + b[0], a[1] + b[1]];
}
export function sub(a: Point, b: Point): Point {
  return [a[0] - b[0], a[1] - b[1]];
}
export function mul(v: Point, k: number): Point {
  return [v[0] * k, v[1] * k];
}
/** Euclidean length. */
export function norm(v: Point): number {
  return Math.hypot(v[0], v[1]);
}
/** `a + (b - a) * t`. */
export function lerp(a: Point, b: Point, t: number): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

// --- Mobject ---------------------------------------------------------------------------

const RAW = Symbol("aula.mobject");
const ANIMATION = Symbol("aula.animation");

/** The engine handle of a Mobject. */
export function raw(m: Mobject): RawMobject {
  return m[RAW];
}

function isPoint(v: unknown): v is Point {
  return Array.isArray(v) && v.length === 2 && typeof v[0] === "number" && typeof v[1] === "number";
}

/** An argument error with Manim's name of the function. */
export function wrong(label: string, message: string, hint?: string): never {
  return fault(`${label}: ${message}`, hint);
}

/** The Mobjects of rest arguments, arrays flattened. */
export function mobjects(items: readonly Mobjects[]): RawMobject[] {
  return items.flatMap((v) => (v instanceof Mobject ? [raw(v)] : mobjects(v)));
}

/** The callback ids of each updater function, for `removeUpdater`. */
const updaterIds = new WeakMap<object, number[]>();

/** The one wrapper of each live node, by `id()`. A live wrapper holds its node, so the id of a
 * live wrapper is not used by another node. */
const wrappers = new Map<number, WeakRef<Mobject>>();
const collected = new FinalizationRegistry<number>((id) => {
  if (wrappers.get(id)?.deref() === undefined) wrappers.delete(id);
});

/** The wrapper of the node of `handle`: the one that exists, or a new Mobject. An unused
 * handle is freed when it is collected (jco's dispose of a handle from a list frees the
 * wrong handle). */
export function wrap(handle: RawMobject): Mobject {
  return wrappers.get(handle.id())?.deref() ?? new Mobject(handle);
}

/** An integer property key, as Python indexes (negative from the end). */
const INDEX = /^-?\d+$/;

/** `group[i]`: child `i` (negative from the end), or undefined. */
const indexing: ProxyHandler<Mobject> = {
  get(target, key, receiver) {
    if (typeof key === "string" && INDEX.test(key)) return target.submobjects.at(Number(key));
    return Reflect.get(target, key, receiver);
  },
};

/** One node of the picture tree. Each node has one Mobject: `group[0] === circle` when `circle`
 * is the first child of `group`. `group[i]` is child `i` (negative from the end), `length` is
 * the number of children, and `for (const m of group)` goes through the children. Methods
 * that change it return it, so they chain. */
export class Mobject {
  readonly [RAW]: RawMobject;
  /** Child `i` (Manim `group[i]`); negative counts from the end. */
  readonly [index: number]: Mobject;

  constructor(handle: RawMobject) {
    this[RAW] = handle;
    const self = new Proxy(this, indexing);
    wrappers.set(handle.id(), new WeakRef(self));
    collected.register(self, handle.id());
    // oxlint-disable-next-line no-constructor-return -- the Proxy gives `group[i]`; it is the one wrapper of the node
    return self;
  }

  // tree
  /** The children (Manim `submobjects`). */
  get submobjects(): Mobject[] {
    return raw(this).children().map(wrap);
  }
  /** The number of children (Manim `len(group)`). */
  get length(): number {
    return this.submobjects.length;
  }
  /** The children, in order (Manim `for m in group`). */
  *[Symbol.iterator](): Iterator<Mobject> {
    yield* this.submobjects;
  }
  add(...items: Mobjects[]): this {
    for (const m of mobjects(items)) raw(this).add(m);
    return this;
  }
  remove(...items: Mobjects[]): this {
    for (const m of mobjects(items)) raw(this).remove(m);
    return this;
  }
  /** This node and every descendant, depth first. */
  getFamily(): Mobject[] {
    return raw(this).family().map(wrap);
  }
  /** True when `m` is this node or inside it. */
  contains(m: Mobject): boolean {
    return raw(this).contains(raw(m));
  }
  hasPoints(): boolean {
    return raw(this).hasPoints();
  }
  /** A number for the node while it lives. `a === b` also compares nodes. */
  id(): number {
    return raw(this).id();
  }
  copy(): Mobject {
    return wrap(raw(this).copy());
  }

  // measuring
  /** `[[minX, minY], [maxX, maxY]]`, or undefined without points. */
  bounds(): [Point, Point] | undefined {
    return raw(this).bounds();
  }
  getCriticalPoint(direction: Point): Point {
    return raw(this).critical(direction);
  }
  getCenter(): Point {
    return raw(this).center();
  }
  getLeft(): Point {
    return raw(this).leftPoint();
  }
  getRight(): Point {
    return raw(this).rightPoint();
  }
  getTop(): Point {
    return raw(this).topPoint();
  }
  getBottom(): Point {
    return raw(this).bottomPoint();
  }
  getX(): number {
    return raw(this).x();
  }
  getY(): number {
    return raw(this).y();
  }
  get width(): number {
    return raw(this).width();
  }
  /** Scales the mobject to this width (Manim's `width` setter: `scaleToFitWidth`). */
  set width(value: number) {
    this.scaleToFitWidth(value);
  }
  get height(): number {
    return raw(this).height();
  }
  /** Scales the mobject to this height (Manim's `height` setter: `scaleToFitHeight`). */
  set height(value: number) {
    this.scaleToFitHeight(value);
  }
  /** The x of the left edge. */
  left(): number {
    return raw(this).left();
  }
  right(): number {
    return raw(this).right();
  }
  top(): number {
    return raw(this).top();
  }
  bottom(): number {
    return raw(this).bottom();
  }
  getStart(): Point {
    return raw(this).start();
  }
  /** The last point (an arrow: its tip). */
  getEnd(): Point {
    return raw(this).end();
  }
  isClosed(): boolean {
    return raw(this).isClosed();
  }
  getCubicBezierTuples(): [Point, Point, Point, Point][] {
    return raw(this).bezierTuples();
  }
  pointFromProportion(alpha: number): Point {
    return raw(this).pointFromProportion(alpha);
  }
  /** The critical point in a corner direction, such as `m.UR` (Manim `get_corner`). */
  getCorner(direction: Point): Point {
    return this.getCriticalPoint(direction);
  }
  /** The critical point in an edge direction, such as `m.UP` (Manim `get_edge_center`). */
  getEdgeCenter(direction: Point): Point {
    return this.getCriticalPoint(direction);
  }
  /** `getEnd() - getStart()` (Manim `Line.get_vector`). */
  getVector(): Point {
    return sub(this.getEnd(), this.getStart());
  }
  /** The distance from `getStart()` to `getEnd()` (Manim `Line.get_length`). */
  getLength(): number {
    return norm(this.getVector());
  }
  /** The angle of `getVector()`, in radians from the x axis (Manim `Line.get_angle`). */
  getAngle(): number {
    const [x, y] = this.getVector();
    return Math.atan2(y, x);
  }
  /** `getVector()` with length 1, or `[0, 0]` (Manim `Line.get_unit_vector`). */
  getUnitVector(): Point {
    const v = this.getVector();
    const n = norm(v);
    return n === 0 ? [0, 0] : mul(v, 1 / n);
  }

  // placing
  /** Moves the centre to the origin (Manim `center`). */
  center(): this {
    return this.moveTo(ORIGIN);
  }
  /** Moves along x so that the critical point in `direction` has x `x` (Manim `set_x`). */
  setX(x: number, direction: Point = ORIGIN): this {
    return this.shift([x - this.getCriticalPoint(direction)[0], 0]);
  }
  /** Moves along y so that the critical point in `direction` has y `y` (Manim `set_y`). */
  setY(y: number, direction: Point = ORIGIN): this {
    return this.shift([0, y - this.getCriticalPoint(direction)[1]]);
  }
  /** Maps every point of the family through `f`. */
  applyFunction(f: (p: Point) => Point): this {
    const id = register(f);
    raw(this).applyPoints(id);
    return this;
  }
  shift(vector: Point): this {
    raw(this).shift(vector);
    return this;
  }
  scale(scaleFactor: number, opts: { aboutPoint?: Point; aboutEdge?: Point } = {}): this {
    const o = opts;
    if (o.aboutPoint !== undefined) raw(this).scaleAbout(scaleFactor, o.aboutPoint ?? ORIGIN);
    else if (o.aboutEdge !== undefined) raw(this).scaleAboutEdge(scaleFactor, o.aboutEdge ?? ORIGIN);
    else raw(this).scale(scaleFactor);
    return this;
  }
  /** Stretches axis `dim` (0 x, 1 y) by `factor` about the critical point `aboutEdge`. */
  stretch(factor: number, dim: number, opts: { aboutEdge?: Point } = {}): this {
    raw(this).stretch(factor, dim, opts.aboutEdge ?? ORIGIN);
    return this;
  }
  stretchToFitHeight(height: number, opts: { aboutEdge?: Point } = {}): this {
    raw(this).stretchToFitHeight(height, opts.aboutEdge ?? ORIGIN);
    return this;
  }
  stretchToFitWidth(width: number, opts: { aboutEdge?: Point } = {}): this {
    raw(this).stretchToFitWidth(width, opts.aboutEdge ?? ORIGIN);
    return this;
  }
  scaleToFitWidth(width: number): this {
    raw(this).scaleToFitWidth(width);
    return this;
  }
  scaleToFitHeight(height: number): this {
    raw(this).scaleToFitHeight(height);
    return this;
  }
  /** Shrinks (never grows) to at most `width`. */
  fitWidth(width: number): this {
    raw(this).fitWidth(width);
    return this;
  }
  rotate(angle: number, opts: { aboutPoint?: Point } = {}): this {
    const about = opts.aboutPoint;
    if (about === undefined) raw(this).rotate(angle);
    else raw(this).rotateAbout(angle, about);
    return this;
  }
  moveTo(pointOrMobject: Point | Mobject, opts: { alignedEdge?: Point } = {}): this {
    const edge = opts.alignedEdge;
    if (pointOrMobject instanceof Mobject) {
      const target = pointOrMobject;
      if (edge === undefined) raw(this).moveToMobject(raw(target));
      else raw(this).moveToAligned(target.getCriticalPoint(edge), edge);
    } else if (edge === undefined) raw(this).moveTo(pointOrMobject);
    else raw(this).moveToAligned(pointOrMobject, edge);
    return this;
  }
  /** Puts the mobject `buff` away from `mobjectOrPoint` in `direction`. With `alignedEdge`,
   * the edges of both in that direction line up (Manim `aligned_edge`). */
  nextTo(
    mobjectOrPoint: Mobject | Point,
    direction: Point = RIGHT,
    opts: { buff?: number; alignedEdge?: Point } = {},
  ): this {
    const { buff = MED_SMALL_BUFF, alignedEdge = ORIGIN } = opts;
    if (mobjectOrPoint instanceof Mobject) raw(this).nextTo(raw(mobjectOrPoint), direction, buff, alignedEdge);
    else raw(this).nextToPoint(mobjectOrPoint, direction, buff, alignedEdge);
    return this;
  }
  toCorner(corner: Point = DL, opts: { buff?: number } = {}): this {
    raw(this).toCorner(corner, opts.buff ?? MED_LARGE_BUFF);
    return this;
  }
  toEdge(edge: Point = LEFT, opts: { buff?: number } = {}): this {
    raw(this).toEdge(edge, opts.buff ?? MED_LARGE_BUFF);
    return this;
  }
  /** Moves the mobject so that its edge in `direction` lines up with the same edge of
   * `mobjectOrPoint` (or with the point), on each axis where `direction` is not 0. */
  alignTo(mobjectOrPoint: Mobject | Point, direction: Point = ORIGIN): this {
    if (mobjectOrPoint instanceof Mobject) raw(this).alignTo(raw(mobjectOrPoint), direction);
    else raw(this).alignToPoint(mobjectOrPoint, direction);
    return this;
  }
  replace(mobject: Mobject, opts: { dimToMatch?: number; stretch?: boolean } = {}): this {
    raw(this).replace(raw(mobject), opts.dimToMatch ?? 0, opts.stretch ?? false);
    return this;
  }
  /** Rotates and scales the own straight path so it runs from `start` to `end`. */
  putStartAndEndOn(start: Point, end: Point): this {
    raw(this).putStartAndEndOn(start, end);
    return this;
  }
  /** Puts each submobject next to the one before it in `direction`. `center` (true) then
   * moves the group to the origin; `alignedEdge` lines up the edges of the submobjects. */
  arrange(direction: Point = RIGHT, opts: { buff?: number; center?: boolean; alignedEdge?: Point } = {}): this {
    const { buff = MED_SMALL_BUFF, center = true, alignedEdge = ORIGIN } = opts;
    raw(this).arrange(direction, buff, center, alignedEdge);
    return this;
  }
  /** Puts the submobjects in a grid, row by row, and keeps the center of the group. With no
   * `rows` and `cols`, the grid is about square; with one of them, the other fits all the
   * submobjects. */
  arrangeInGrid(opts: { rows?: number; cols?: number; buff?: number } = {}): this {
    raw(this).arrangeInGrid(opts.rows, opts.cols, opts.buff ?? MED_SMALL_BUFF);
    return this;
  }

  // style
  /** `setFill(color, { opacity })`; `setFill({ opacity })` keeps the colour. */
  setFill(color?: Color | { opacity?: number }, opts: { opacity?: number } = {}): this {
    const c = typeof color === "string" ? color : undefined;
    const o = typeof color === "object" ? color : opts;
    raw(this).setFill(c, o.opacity);
    return this;
  }
  /** `setStroke(color, { width, opacity })`; `setStroke({ width })` keeps the colour. */
  setStroke(
    color?: Color | { width?: number; opacity?: number },
    opts: { width?: number; opacity?: number } = {},
  ): this {
    const c = typeof color === "string" ? color : undefined;
    const o = typeof color === "object" ? color : opts;
    raw(this).setStroke(c, o.width, o.opacity);
    return this;
  }
  setColor(color: Color): this {
    raw(this).setColor(color);
    return this;
  }
  setOpacity(opacity: number): this {
    raw(this).setOpacity(opacity);
    return this;
  }
  /** Multiplies both opacities by `1 - darkness`. */
  fade(darkness = 0.5): this {
    raw(this).fade(darkness);
    return this;
  }
  getFillOpacity(): number {
    return raw(this).fillOpacity();
  }
  getStrokeOpacity(): number {
    return raw(this).strokeOpacity();
  }
  getStrokeWidth(): number {
    return raw(this).strokeWidth();
  }
  getFillColor(): Color {
    return raw(this).fillColor();
  }
  getStrokeColor(): Color {
    return raw(this).strokeColor();
  }

  // copies
  /** Takes the points and styles of `other`'s family, member by member (same tree shape). */
  becomePointsOf(other: Mobject): this {
    raw(this).becomePointsOf(raw(other));
    return this;
  }
  /** Becomes a copy of `other`: points, styles, children, kind and flags. */
  become(other: Mobject): this {
    raw(this).becomeCopyOf(raw(other));
    return this;
  }
  /** Keeps a copy as `target` and returns it (Manim `generate_target`). Change the target,
   * then play `m.MoveToTarget(mob)`. */
  generateTarget(): Mobject {
    return wrap(raw(this).generateTarget());
  }
  /** The target of `generateTarget` (Manim `target`). Reading it without a target is an error. */
  get target(): Mobject {
    const t = raw(this).target();
    if (t === undefined) {
      return wrong("target", "the Mobject has no target", "call mob.generateTarget() first");
    }
    return wrap(t);
  }
  set target(target: Mobject) {
    raw(this).setTarget(raw(target));
  }
  /** Keeps a copy of the current state (Manim `save_state`). `restore()` and `m.Restore(mob)`
   * go back to it. */
  saveState(): this {
    raw(this).saveState();
    return this;
  }
  /** Becomes the state that `saveState` kept (Manim `restore`). */
  restore(): this {
    raw(this).restore();
    return this;
  }

  /** The own control points, four for each curve: `[anchor, handle, handle, anchor]`
   * (Manim `points`). The children are not included. */
  getPoints(): Point[] {
    return raw(this).getPoints();
  }
  /** Sets the own path from control points, four for each curve, as `getPoints` gives
   * them (Manim `set_points`). The style stays. */
  setPoints(controlPoints: readonly Point[]): this {
    raw(this).setPoints([...controlPoints]);
    return this;
  }
  /** Sets the own path to a smooth curve through `points` (Manim `set_points_smoothly`).
   * The style stays. */
  setPointsSmoothly(anchors: readonly Point[]): this {
    raw(this).setPointsSmoothly([...anchors]);
    return this;
  }
  /** Adds a filled triangle tip in the stroke colour (Manim `add_tip`). The path is
   * shortened to end at the base of the tip. A tip at the end makes the Mobject an arrow
   * for the arrow checks. */
  addTip(opts: { tipLength?: number; tipWidth?: number; atStart?: boolean } = {}): this {
    const tipLength = opts.tipLength ?? 0.35;
    raw(this).addTip(tipLength, opts.tipWidth ?? tipLength, opts.atStart ?? false);
    return this;
  }

  /** The text without whitespace ("" for a non-text). */
  text(): string {
    return raw(this).text();
  }
  get fontSize(): number {
    return raw(this).fontSize();
  }

  // updaters
  /** Runs `f(m, dt)` on every frame while on stage; with `callUpdater`, once now with dt 0. */
  addUpdater(f: (m: this, dt: number) => void, opts: { callUpdater?: boolean } = {}): this {
    const id = register((dt: number) => {
      f(this, dt);
    });
    updaterIds.set(f, [...(updaterIds.get(f) ?? []), id]);
    raw(this).addUpdater(id, opts.callUpdater ?? false);
    return this;
  }
  /** Removes `f` from the updaters of this node (Manim `remove_updater`). */
  removeUpdater(f: (m: this, dt: number) => void): this {
    for (const id of updaterIds.get(f) ?? []) raw(this).removeUpdater(id);
    return this;
  }
  clearUpdaters(): this {
    raw(this).clearUpdaters();
    return this;
  }
  hasUpdaters(): boolean {
    return raw(this).hasUpdaters();
  }
  update(dt = 0): this {
    raw(this).update(dt);
    return this;
  }
  suspendUpdating(): this {
    raw(this).suspendUpdating();
    return this;
  }
  resumeUpdating(): this {
    raw(this).resumeUpdating();
    return this;
  }

  /** Manim's `.animate`: the Mobject methods change a copy, played as one animation. */
  get animate(): AnimationBuilder {
    return builder(this);
  }
}

// --- animations ------------------------------------------------------------------------

/** The options every animation takes. */
export interface AnimationOptions {
  rateFunc?: RateFunc;
  lagRatio?: number;
  remover?: boolean;
  /** Seconds (Manim `run_time`): 1 by default, the length of its animations for a group. The
   * `runTime` of `s.play` replaces it. */
  runTime?: number;
}

/** One animation: it plays once. */
export class Animation {
  readonly [ANIMATION]: RawAnimation;

  constructor(handle: RawAnimation) {
    this[ANIMATION] = handle;
  }

  /** Manim `set_rate_func`: a built-in rate function such as `m.smooth`, or any `(t) => number`. */
  setRateFunc(f: RateFunc): this {
    this[ANIMATION].setRateFunc(rateFunc(f));
    return this;
  }
}

/** The Mobject methods that return the Mobject (they chain on `.animate`). */
type Chaining = {
  [K in Exclude<keyof Mobject, "animate">]: Mobject[K] extends (...args: never[]) => Mobject ? K : never;
}[Exclude<keyof Mobject, "animate">];

type BuilderMethods = {
  [K in Chaining]: (...args: Parameters<Mobject[K]>) => AnimationBuilder;
};

/** `mob.animate.shift(m.UP).setColor(c)`, or `mob.animate({ rateFunc, pathArc }).shift(m.UP)`: an
 * Animation to a copy of `mob` that the chained Mobject methods change. */
export type AnimationBuilder = Animation &
  BuilderMethods &
  ((opts: AnimationOptions & { pathArc?: number }) => AnimationBuilder);

function builder(m: Mobject): AnimationBuilder {
  const target = m.copy();
  const animation = new Animation(engine.animateTo(raw(m), raw(target)));
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a Proxy has the type of its target; the traps make it a builder
  const self = new Proxy(() => undefined, {
    apply(_t, _this, args: unknown[]) {
      withOptions(animation, "animate", isOptions(args[0]) ? args[0] : {});
      return self;
    },
    get(_t, key) {
      if (typeof key === "symbol" || key in animation) return Reflect.get(animation, key);
      const method: unknown = Reflect.get(target, key);
      if (typeof method !== "function") return undefined;
      return (...args: unknown[]) => {
        Reflect.apply(method, target, args);
        return self;
      };
    },
    getPrototypeOf() {
      return Animation.prototype;
    },
  }) as unknown as AnimationBuilder;
  return self;
}

/** Animations as `s.play` and the groups take them: arrays flatten. */
export type Animations = Animation | readonly Animations[];

function animationOf(label: string, v: Animation, at: string): RawAnimation {
  if (v[ANIMATION].used()) {
    fault(
      `${label}: ${at} was already played or put in another animation`,
      "an Animation plays once: make a new one for each play",
    );
  }
  return v[ANIMATION];
}

function isOptions(v: unknown): v is Record<string, unknown> {
  return (
    typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof Mobject) && !(v instanceof Animation)
  );
}

/** Rest arguments `T` with an optional options object `O` last. */
export function split<T, O>(args: readonly (T | O)[]): [T[], O | undefined] {
  const last = args.at(-1);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- an options object is the last argument only
  return isOptions(last) ? [args.slice(0, -1) as T[], last as O] : [[...args] as T[], undefined];
}

/** The animations of rest arguments (arrays flatten), each checked. */
function animations(label: string, items: readonly Animations[]): RawAnimation[] {
  const out: RawAnimation[] = [];
  const walk = (v: Animations, at: string): void => {
    if (v instanceof Animation) out.push(animationOf(label, v, at));
    else
      v.forEach((x, i) => {
        walk(x, `${at}[${String(i)}]`);
      });
  };
  items.forEach((v, i) => {
    walk(v, `animations[${String(i)}]`);
  });
  return out;
}

function withOptions(
  a: Animation,
  label: string,
  o: AnimationOptions & { pathArc?: number; shift?: Point; scale?: number },
): Animation {
  const h = a[ANIMATION];
  if (o.shift !== undefined) h.setShift(o.shift);
  if (o.scale !== undefined) h.setScale(o.scale);
  if (o.pathArc !== undefined) h.setPathArc(o.pathArc);
  if (o.rateFunc !== undefined) h.setRateFunc(rateFunc(o.rateFunc));
  if (o.lagRatio !== undefined) h.setLagRatio(o.lagRatio);
  if (o.remover === true) h.setRemover();
  if (o.runTime !== undefined) h.setRunTime(o.runTime);
  if (label === "") return a;
  return a;
}

function anim(
  label: string,
  make: () => RawAnimation,
  o: AnimationOptions & { pathArc?: number; shift?: Point; scale?: number } = {},
): Animation {
  return withOptions(new Animation(make()), label, o);
}

export function Transform(
  mobject: Mobject,
  target: Mobject,
  opts: AnimationOptions & { pathArc?: number } = {},
): Animation {
  return anim("Transform", () => engine.transform(raw(mobject), raw(target)), opts);
}
export function ReplacementTransform(
  mobject: Mobject,
  target: Mobject,
  opts: AnimationOptions & { pathArc?: number } = {},
): Animation {
  return anim("ReplacementTransform", () => engine.replacementTransform(raw(mobject), raw(target)), opts);
}
/** A copy of `mobject` morphs into `target`, which is added; `mobject` stays (Manim
 * `TransformFromCopy`). */
export function TransformFromCopy(
  mobject: Mobject,
  target: Mobject,
  opts: AnimationOptions & { pathArc?: number } = {},
): Animation {
  return anim("TransformFromCopy", () => engine.transformFromCopy(raw(mobject), raw(target)), opts);
}
/** Morphs `mobject` into its `target` (Manim `MoveToTarget`): call `generateTarget()` first. */
export function MoveToTarget(mobject: Mobject, opts: AnimationOptions & { pathArc?: number } = {}): Animation {
  return anim("MoveToTarget", () => engine.moveToTarget(raw(mobject)), opts);
}
/** Morphs `mobject` back into the state that `saveState()` kept (Manim `Restore`). */
export function Restore(mobject: Mobject, opts: AnimationOptions & { pathArc?: number } = {}): Animation {
  return anim("Restore", () => engine.restore(raw(mobject)), opts);
}
/** The options of FadeIn (Manim's keyword arguments). */
export type FadeInOptions = AnimationOptions & { shift?: Point; scale?: number };
/** The options of FadeOut (Manim's keyword arguments). */
export type FadeOutOptions = AnimationOptions & { shift?: Point; scale?: number; targetPosition?: Point };

/** The mobject that a fade plays: the one mobject, or a group of them (Manim `Group`). */
function faded(first: Mobject, others: readonly Mobject[]): Mobject {
  return others.length === 0 ? first : VGroup(first, ...others);
}

/** Fades in one or more mobjects: `FadeIn(a, b, { shift })`. Several fade in as one group. */
export function FadeIn(mobject: Mobject, ...more: (Mobject | FadeInOptions)[]): Animation {
  const [others, o] = split<Mobject, FadeInOptions>(more);
  return anim("FadeIn", () => engine.fadeIn(raw(faded(mobject, others))), o);
}
/** Fades out one or more mobjects, then removes them: `FadeOut(a, b, { shift })`. Several fade
 * out as one group. */
export function FadeOut(mobject: Mobject, ...more: (Mobject | FadeOutOptions)[]): Animation {
  const [others, o = {}] = split<Mobject, FadeOutOptions>(more);
  const { targetPosition, ...rest } = o;
  const target = faded(mobject, others);
  if (targetPosition !== undefined) return anim("FadeOut", () => engine.fadeOutTo(raw(target), targetPosition), rest);
  return anim("FadeOut", () => engine.fadeOut(raw(target)), rest);
}
/** `a` stretches onto `b` while fading out, and `b` fades in. */
export function FadeTransform(mobject: Mobject, target: Mobject, opts: AnimationOptions = {}): Animation {
  return anim("FadeTransform", () => engine.fadeTransform(raw(mobject), raw(target)), opts);
}
export function Create(mobject: Mobject, opts: AnimationOptions = {}): Animation {
  return anim("Create", () => engine.create(raw(mobject)), opts);
}
export function Uncreate(mobject: Mobject, opts: AnimationOptions = {}): Animation {
  return anim("Uncreate", () => engine.uncreate(raw(mobject)), opts);
}
/** Draws the mobject part by part, outline then fill: 1 second by default, or 2 seconds from 15
 * parts with points. */
export function Write(mobject: Mobject, opts: AnimationOptions = {}): Animation {
  return anim("Write", () => engine.write(raw(mobject)), opts);
}
/** `Write` backwards, then removed (Manim `Unwrite`). With `reverse` (the default) the last
 * part is erased first. */
export function Unwrite(mobject: Mobject, opts: AnimationOptions & { reverse?: boolean } = {}): Animation {
  const { reverse = true, ...rest } = opts;
  return anim("Unwrite", () => engine.unwrite(raw(mobject), reverse), rest);
}
/** Draws the outlines, then fills them (2 seconds by default). */
export function DrawBorderThenFill(mobject: Mobject, opts: AnimationOptions = {}): Animation {
  return anim("DrawBorderThenFill", () => engine.drawBorderThenFill(raw(mobject)), opts);
}
export function GrowFromPoint(mobject: Mobject, point: Point, opts: AnimationOptions = {}): Animation {
  return anim("GrowFromPoint", () => engine.growFromPoint(raw(mobject), point), opts);
}
export function GrowFromEdge(mobject: Mobject, edge: Point, opts: AnimationOptions = {}): Animation {
  return anim("GrowFromEdge", () => engine.growFromEdge(raw(mobject), edge), opts);
}
export function GrowFromCenter(mobject: Mobject, opts: AnimationOptions = {}): Animation {
  return anim("GrowFromCenter", () => engine.growFromCenter(raw(mobject)), opts);
}
export function GrowArrow(arrow: Mobject, opts: AnimationOptions = {}): Animation {
  return anim("GrowArrow", () => engine.growArrow(raw(arrow)), opts);
}
/** Scales the mobject by `scaleFactor` and gives it `color`, then goes back (rate
 * `thereAndBack`). The default colour is Manim's `PURE_YELLOW`, `m.YELLOW`. */
export function Indicate(
  mobject: Mobject,
  opts: AnimationOptions & { scaleFactor?: number; color?: Color } = {},
): Animation {
  const { scaleFactor = 1.2, color = YELLOW, ...rest } = opts;
  return anim("Indicate", () => engine.indicate(raw(mobject), scaleFactor, color), rest);
}
/** The shape of Circumscribe: `m.Rectangle` or `m.Circle`. */
export type CircumscribeShape = typeof Rectangle | typeof Circle;
/** The options of Circumscribe (Manim's keyword arguments). */
export type CircumscribeOptions = AnimationOptions & {
  shape?: CircumscribeShape;
  fadeIn?: boolean;
  fadeOut?: boolean;
  timeWidth?: number;
  buff?: number;
  color?: Color;
  strokeWidth?: number;
};
/** A temporary line around the mobject: `Circumscribe(mob, m.Circle, opts)` or
 * `Circumscribe(mob, opts)`. With no fades, a flash of `timeWidth` passes around the shape.
 * `fadeIn` fades the shape in (else it is drawn), and `fadeOut` fades it out (else it is
 * undrawn), each in half the run time. */
export function Circumscribe(
  mobject: Mobject,
  shapeOrOpts: CircumscribeShape | CircumscribeOptions = {},
  opts: CircumscribeOptions = {},
): Animation {
  const o = typeof shapeOrOpts === "function" ? { ...opts, shape: shapeOrOpts } : shapeOrOpts;
  const {
    shape: frame = Rectangle,
    fadeIn = false,
    fadeOut = false,
    timeWidth = 0.3,
    buff = SMALL_BUFF,
    color = YELLOW,
    strokeWidth = 4,
    ...rest
  } = o;
  const options = {
    shape: frame === Circle ? ("circle" as const) : ("rectangle" as const),
    fadeIn,
    fadeOut,
    timeWidth,
    buff,
    color,
    strokeWidth,
  };
  return anim("Circumscribe", () => engine.circumscribe(raw(mobject), options), rest);
}
/** The options of Flash (Manim's keyword arguments). */
export type FlashOptions = AnimationOptions & {
  lineLength?: number;
  numLines?: number;
  flashRadius?: number;
  lineStrokeWidth?: number;
  color?: Color;
  timeWidth?: number;
};
/** Lines that flash outward around a point, or around the center of a mobject. Each line runs
 * from `flashRadius` to `flashRadius + lineLength` from the center. */
export function Flash(pointOrMobject: Point | Mobject, opts: FlashOptions = {}): Animation {
  const {
    lineLength = 0.2,
    numLines = 12,
    flashRadius = 0.1,
    lineStrokeWidth = 3,
    color = YELLOW,
    timeWidth = 1,
    ...rest
  } = opts;
  const point = pointOrMobject instanceof Mobject ? pointOrMobject.getCenter() : pointOrMobject;
  const options = { lineLength, numLines, flashRadius, lineStrokeWidth, color, timeWidth };
  return anim("Flash", () => engine.flash(point, options), rest);
}
/** Grows the mobject a little and rocks it, then settles back (2 seconds by default). */
export function Wiggle(mobject: Mobject, opts: AnimationOptions = {}): Animation {
  return anim("Wiggle", () => engine.wiggle(raw(mobject)), opts);
}
export function MoveAlongPath(mobject: Mobject, path: Mobject, opts: AnimationOptions = {}): Animation {
  return anim("MoveAlongPath", () => engine.moveAlongPath(raw(mobject), raw(path)), opts);
}
export function Rotate(
  mobject: Mobject,
  angle: number = PI,
  opts: AnimationOptions & { aboutPoint?: Point } = {},
): Animation {
  const { aboutPoint, ...rest } = opts;
  return anim("Rotate", () => engine.rotate(raw(mobject), angle, aboutPoint ?? mobject.getCenter()), rest);
}
/** Calls `update(m, alpha)` on every frame (rate smooth). */
export function UpdateFromAlphaFunc(
  mobject: Mobject,
  update: (m: Mobject, alpha: number) => void,
  opts: AnimationOptions = {},
): Animation {
  const id = register((alpha: number) => {
    update(mobject, alpha);
  });
  return anim("UpdateFromAlphaFunc", () => engine.updateFromAlpha(raw(mobject), id), opts);
}
/** Parts with the same LaTeX morph into each other, the others fade; at the end `target`
 * takes the place of `mobject` (Manim `TransformMatchingTex`). */
export function TransformMatchingTex(
  mobject: MathTexMobject,
  target: MathTexMobject,
  opts: AnimationOptions & { pathArc?: number } = {},
): Animation {
  return anim(
    "TransformMatchingTex",
    () => engine.transformMatching(raw(mobject), raw(target), [...mobject.texStrings], [...target.texStrings]),
    opts,
  );
}
/** Parts with the same shape (the same points after each is centred and scaled to height
 * 1) morph into each other, the others fade; at the end `target` takes the place of
 * `mobject` (Manim `TransformMatchingShapes`). */
export function TransformMatchingShapes(
  mobject: Mobject,
  target: Mobject,
  opts: AnimationOptions & { pathArc?: number } = {},
): Animation {
  return anim("TransformMatchingShapes", () => engine.transformMatchingShapes(raw(mobject), raw(target)), opts);
}
/** Plays animations as one. */
export function AnimationGroup(...args: (Animations | AnimationOptions)[]): Animation {
  const [items, o] = split<Animations, AnimationOptions>(args);
  return anim("AnimationGroup", () => engine.animationGroup(animations("AnimationGroup", items)), o);
}
export function LaggedStart(...args: (Animations | AnimationOptions)[]): Animation {
  const [items, o = {}] = split<Animations, AnimationOptions>(args);
  const { lagRatio = 0.05, ...rest } = o;
  return anim("LaggedStart", () => engine.laggedStart(animations("LaggedStart", items), lagRatio), rest);
}
export function Succession(...args: (Animations | AnimationOptions)[]): Animation {
  const [items, o] = split<Animations, AnimationOptions>(args);
  return anim("Succession", () => engine.succession(animations("Succession", items)), o);
}
/** Holds the picture for `runTime` seconds, as an animation (Manim `Wait`): a pause in a
 * `Succession`. */
export function Wait(runTime = 1): Animation {
  return anim("Wait", () => engine.wait(), { runTime });
}
/** Plays the animations to their end at once, off stage (not in Manim). */
export function settle(...items: Animations[]): void {
  engine.settle(animations("settle", items));
}

/** The animations of `tracker.animate`. */
interface TrackerMethods {
  setValue(value: number): Animation;
  incrementValue(delta: number): Animation;
}

/** `tracker.animate`: `.setValue(v)` and `.incrementValue(d)`, or called with the animation
 * options first, as `mob.animate`. */
export type TrackerBuilder = TrackerMethods & ((opts: AnimationOptions) => TrackerMethods);

/** A number that animations change and updaters read. */
class Tracker {
  readonly #raw: RawTracker;

  constructor(value = 0) {
    this.#raw = new engine.Tracker(value);
  }

  getValue(): number {
    return this.#raw.getValue();
  }
  setValue(value: number): this {
    this.#raw.setValue(value);
    return this;
  }
  incrementValue(dValue: number): this {
    return this.setValue(this.getValue() + dValue);
  }
  /** Sets the value between the values of two trackers at `alpha` (Manim `interpolate`).
   * `pathFunc` maps `[a, 0]`, `[b, 0]` and `alpha` to the point whose x is the value. */
  interpolate(
    mobject1: Tracker,
    mobject2: Tracker,
    alpha: number,
    pathFunc: (a: Point, b: Point, alpha: number) => Point = lerp,
  ): this {
    return this.setValue(pathFunc([mobject1.getValue(), 0], [mobject2.getValue(), 0], alpha)[0]);
  }
  /** `tracker.animate.setValue(v)`, `tracker.animate.incrementValue(d)`, or with the
   * animation options first: `tracker.animate({ rateFunc }).setValue(v)`. */
  get animate(): TrackerBuilder {
    const t = this.#raw;
    let options: AnimationOptions = {};
    const methods: TrackerMethods = {
      setValue: (value) => withOptions(new Animation(t.animateTo(value)), "animate", options),
      incrementValue: (delta) => withOptions(new Animation(t.animateBy(delta)), "animate", options),
    };
    const call = (opts: AnimationOptions): TrackerMethods => {
      options = opts;
      return methods;
    };
    return Object.assign(call, methods);
  }
}

/** A ValueTracker. */
export type ValueTracker = Tracker;
/** `ValueTracker(value)` (Manim; called without `new`). */
export function ValueTracker(value = 0): ValueTracker {
  return new Tracker(value);
}

// --- shapes ----------------------------------------------------------------------------

/** The style options of every shape (Manim's VMobject keyword arguments). `color` sets the
 * fill and stroke colours; `fillColor` and `strokeColor` then replace one of them. */
export interface StyleOptions {
  color?: Color;
  fillColor?: Color;
  fillOpacity?: number;
  strokeColor?: Color;
  strokeWidth?: number;
  strokeOpacity?: number;
}

/** A new shape with the style options applied, in Manim's order. */
export function shape(make: () => RawMobject, style: StyleOptions = {}): Mobject {
  const m = wrap(make());
  if (style.color !== undefined) raw(m).setColor(style.color);
  raw(m).setFill(style.fillColor, style.fillOpacity);
  raw(m).setStroke(style.strokeColor, style.strokeWidth, style.strokeOpacity);
  return m;
}

/** A text weight (Manim's `weight` and `t2w`): `m.BOLD` and the heavier weights use the house
 * font's semibold face; the others use its regular face. */
export type Weight = string;
/** A text slant (Manim's `slant` and `t2s`): `"ITALIC"` and `"OBLIQUE"` slant the glyphs. */
export type Slant = string;

const HEAVY_WEIGHTS = new Set(["BOLD", "SEMIBOLD", "ULTRABOLD", "HEAVY", "ULTRAHEAVY"]);
const isBold = (w: Weight): boolean => HEAVY_WEIGHTS.has(w);
const isItalic = (s: Slant): boolean => s === "ITALIC" || s === "OBLIQUE";

/** The options of Text and MarkupText (Manim's keyword arguments). */
export interface TextOptions {
  fontSize?: number;
  color?: Color;
  fillOpacity?: number;
  strokeWidth?: number;
  /** Manim's `line_spacing`: -1 (the default) is the font's spacing; another value puts the
   * baselines `(1 + lineSpacing) / 1.3` times as far apart. */
  lineSpacing?: number;
  slant?: Slant;
  weight?: Weight;
  /** A colour for each occurrence of a substring, or for a slice `"[start:end]"` of the
   * text (spaces count). A later key wins where two overlap. */
  t2c?: Readonly<Record<string, Color>>;
  /** A slant for each key, as `t2c`. */
  t2s?: Readonly<Record<string, Slant>>;
  /** A weight for each key, as `t2c`. */
  t2w?: Readonly<Record<string, Weight>>;
  /** A colour gradient for each key, as `t2c`. */
  t2g?: Readonly<Record<string, readonly Color[]>>;
  /** Colours spread over the characters, first to last. */
  gradient?: readonly Color[];
  /** The number of spaces for each tab. */
  tabWidth?: number;
  /** Scales the text to this height. */
  height?: number;
  /** Scales the text to this width. */
  width?: number;
}

/** Manim's `_find_indexes`: the [start, end) character ranges of `key` in `text`. */
export function textRanges(key: string, text: string): [number, number][] {
  const chars = Array.from(text);
  const slice = /^\[(-?\d*):(-?\d*)\]$/.exec(key);
  if (slice !== null) {
    const n = chars.length;
    const at = (x: string | undefined, d: number): number => {
      const v = x === undefined || x === "" ? d : Number(x);
      return Math.min(Math.max(v < 0 ? n + v : v, 0), n);
    };
    const [a, b] = [at(slice[1], 0), at(slice[2], n)];
    return a < b ? [[a, b]] : [];
  }
  if (key === "") return [];
  const out: [number, number][] = [];
  const k = Array.from(key).length;
  for (let i = 0; i + k <= chars.length; i++) {
    if (chars.slice(i, i + k).join("") === key) out.push([i, i + k]);
  }
  return out;
}

function hexOf(c: Color): [number, number, number] {
  const n = Number.parseInt(c.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Manim's `color_gradient`: `n` colours spread evenly over `colors`. */
export function gradientColors(colors: readonly Color[], n: number): Color[] {
  if (colors.length === 0) return [];
  if (colors.length === 1 || n <= 1) return Array.from({ length: n }, () => colors[0] ?? WHITE);
  return Array.from({ length: n }, (_, i) => {
    const x = (i / (n - 1)) * (colors.length - 1);
    const j = Math.min(Math.floor(x), colors.length - 2);
    const a = hexOf(colors[j] ?? WHITE);
    const b = hexOf(colors[j + 1] ?? WHITE);
    const t = x - j;
    const rgb = a.map((v, k) => Math.round(v + ((b[k] ?? 0) - v) * t));
    return `#${rgb.map((v) => v.toString(16).padStart(2, "0").toUpperCase()).join("")}`;
  });
}

/** The glyph index of each character that has a glyph (not whitespace), else -1. */
function glyphIndexes(text: string): number[] {
  let next = 0;
  return Array.from(text).map((c) => (/\s/.test(c) ? -1 : next++));
}

/** Colours the glyphs of `mob` (the text `text`) with `gradient` and each `t2g` key. */
function textGradients(
  mob: Mobject,
  text: string,
  gradient: readonly Color[] | undefined,
  t2g: Readonly<Record<string, readonly Color[]>>,
): void {
  const glyphs = mob.submobjects;
  const index = glyphIndexes(text);
  const paint = (from: number, to: number, colors: readonly Color[]): void => {
    const ids = index.slice(from, to).filter((i) => i >= 0);
    gradientColors(colors, ids.length).forEach((c, k) => glyphs[ids[k] ?? -1]?.setColor(c));
  };
  if (gradient !== undefined) paint(0, index.length, gradient);
  for (const [key, colors] of Object.entries(t2g)) {
    for (const [a, b] of textRanges(key, text)) paint(a, b, colors);
  }
}

/** House-font text (Manim `Text`). All on-screen words use Text. Its submobjects are the
 * glyphs, one for each character that is not whitespace. */
export function Text(text: string, opts: TextOptions = {}): Mobject {
  const {
    fontSize = 48,
    color = WHITE,
    fillOpacity = 1,
    strokeWidth = 0,
    lineSpacing = -1,
    slant = NORMAL,
    weight = NORMAL,
    t2c = {},
    t2s = {},
    t2w = {},
    t2g = {},
    gradient,
    tabWidth = 4,
    height,
    width,
  } = opts;
  const content = text.replaceAll("\t", " ".repeat(tabWidth));
  const mob = wrap(
    engine.text(content, {
      size: fontSize,
      color,
      bold: isBold(weight),
      italic: isItalic(slant),
      ...(lineSpacing === -1 ? {} : { lineSpacing: (1 + lineSpacing) / 1.3 }),
      t2c: Object.entries(t2c),
      t2w: Object.entries(t2w).map(([k, w]) => [k, isBold(w)]),
      t2s: Object.entries(t2s).map(([k, v]) => [k, isItalic(v)]),
    }),
  );
  textGradients(mob, content, gradient, t2g);
  if (fillOpacity !== 1) mob.setFill({ opacity: fillOpacity });
  if (strokeWidth !== 0) mob.setStroke({ width: strokeWidth });
  if (height !== undefined) mob.scaleToFitHeight(height);
  if (width !== undefined) mob.scaleToFitWidth(width);
  return mob;
}

/** The background panel of Code (Manim's `background_config`). Colours default to the
 * formatter style's panel. */
export interface CodeBackgroundConfig {
  buff?: number;
  fillColor?: Color;
  fillOpacity?: number;
  strokeColor?: Color;
  strokeWidth?: number;
  cornerRadius?: number;
}

/** The text of Code (Manim's `paragraph_config`). */
export interface CodeParagraphConfig {
  fontSize?: number;
  /** Extra space between lines, in ems: 0.5 puts the baselines 1.5 ems apart. */
  lineSpacing?: number;
}

/** The options of Code (Manim's keyword arguments). */
export interface CodeOptions {
  /** The source code. */
  codeString: string;
  /** A language name or file extension: typescript (ts), javascript (js), json, rust (rs),
   * python (py) or bash (sh, shell). Omitted: plain text. */
  language?: string;
  /** The colour theme: "dark" (the default) or "light". */
  formatterStyle?: "dark" | "light";
  tabWidth?: number;
  addLineNumbers?: boolean;
  lineNumbersFrom?: number;
  background?: "rectangle" | "window";
  backgroundConfig?: CodeBackgroundConfig;
  paragraphConfig?: CodeParagraphConfig;
}

/** Source code with syntax highlighting: Manim's `Code`. Its submobjects are the background,
 * the line numbers (with `addLineNumbers`) and the code lines. */
export class CodeMobject extends Mobject {
  /** The code lines: line `i` is `codeLines.submobjects[i]`, and its submobjects are its
   * characters that are not whitespace. */
  get codeLines(): Mobject {
    return this.#part(-1);
  }
  /** The line numbers, one submobject for each line, or undefined without them. */
  get lineNumbers(): Mobject | undefined {
    return this.submobjects.length === 3 ? this.#part(1) : undefined;
  }
  /** The panel (with the window buttons as its submobjects). */
  get background(): Mobject {
    return this.#part(0);
  }
  #part(i: number): Mobject {
    const parts = this.submobjects;
    const part = parts.at(i);
    return part ?? wrong("Code", "the code block has lost its parts");
  }
  override copy(): CodeMobject {
    return new CodeMobject(raw(this).copy());
  }
}

/** A code block as a type: what Code returns. */
export type Code = CodeMobject;

/** Warnings of Code calls (a language with no grammar), with their call sites. readRows and
 * drawRows report them at the chapter line. */
const codeWarnings: { message: string; sites: Site[] }[] = [];

/** The Code warnings made from chapter file `file` (named `name`) so far, as diagnostics.
 * The others wait for their chapter. */
function takeCodeWarnings(file: string, name: string): Diagnostic[] {
  const all = codeWarnings.splice(0);
  codeWarnings.push(...all.filter((w) => !w.sites.some((s) => s.file === file)));
  return all
    .filter((w) => w.sites.some((s) => s.file === file))
    .map((w) => ({
      severity: "warning",
      message: w.message,
      location: placeIn(w.sites, file, name),
      stack: [],
      related: [],
    }));
}

/** Source code with syntax highlighting (Manim `Code`): `Code({ codeString, language })`. The
 * engine has grammars for TypeScript, JavaScript, JSON, Rust, Python and Bash. Another
 * language is plain text, and `aula check` reports a warning. */
export function Code(opts: CodeOptions): CodeMobject {
  const style = opts.formatterStyle ?? "dark";
  const bg = opts.backgroundConfig ?? {};
  const text = opts.paragraphConfig ?? {};
  const from = opts.lineNumbersFrom ?? 1;
  if (!Number.isSafeInteger(from)) wrong("Code", `lineNumbersFrom must be an integer; got ${String(from)}`);
  const block = engine.code(opts.codeString, {
    ...(opts.language === undefined ? {} : { language: opts.language }),
    formatterStyle: style,
    tabWidth: opts.tabWidth ?? 4,
    addLineNumbers: opts.addLineNumbers ?? true,
    lineNumbersFrom: BigInt(from),
    background: opts.background ?? "rectangle",
    buff: bg.buff ?? 0.3,
    ...(bg.fillColor === undefined ? {} : { fillColor: bg.fillColor }),
    fillOpacity: bg.fillOpacity ?? 1,
    ...(bg.strokeColor === undefined ? {} : { strokeColor: bg.strokeColor }),
    strokeWidth: bg.strokeWidth ?? 1,
    cornerRadius: bg.cornerRadius ?? 0.2,
    fontSize: text.fontSize ?? 24,
    lineSpacing: text.lineSpacing ?? 0.5,
  });
  if (block.warning !== undefined) codeWarnings.push({ message: block.warning, sites: sites() });
  return new CodeMobject(block.block);
}

/** The options of MathTex and Tex (Manim's keyword arguments). */
export interface TexOptions {
  fontSize?: number;
  color?: Color;
  /** Put between the arguments: " " for MathTex, "" for Tex. */
  argSeparator?: string;
  /** Each occurrence becomes a part of its own. */
  substringsToIsolate?: readonly string[];
  /** Each key becomes a part of its own, in the colour. */
  texToColorMap?: Readonly<Record<string, Color>>;
}

/** How getPartsByTex and setColorByTex compare a part with `tex`. */
export interface TexMatch {
  /** True (the default): the part contains `tex`. False: the part is `tex`. */
  substring?: boolean;
  caseSensitive?: boolean;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Manim's `_break_up_tex_strings`: `{{ … }}` groups and the isolated substrings become parts. */
function texParts(strings: readonly string[], isolate: readonly string[]): string[] {
  let pieces = strings.flatMap((s) => s.split(/{{(.*?)}}/));
  if (pieces.length > strings.length) pieces = pieces.map((p) => p.trim());
  const patterns = isolate.filter((x) => x !== "").map((x) => `(${escapeRegExp(x)})`);
  if (patterns.length > 0) {
    const pattern = new RegExp(patterns.join("|"));
    pieces = pieces.flatMap((p) => p.split(pattern));
  }
  return pieces.filter((p): p is string => typeof p === "string" && p !== "");
}

/** A formula: Manim's `MathTex` or `Tex`. Its submobjects are the parts, one for each
 * argument, `{{ … }}` group and isolated substring; each part's submobjects are its glyphs. */
export class MathTexMobject extends Mobject {
  #texStrings: readonly string[];
  /** The whole LaTeX (Manim `tex_string`). */
  readonly texString: string;

  constructor(handle: RawMobject, texStrings: readonly string[], texString: string) {
    super(handle);
    this.#texStrings = texStrings;
    this.texString = texString;
  }
  /** The LaTeX of each part (Manim `tex_strings`). */
  get texStrings(): readonly string[] {
    return this.#texStrings;
  }
  /** The whole LaTeX (Manim `get_tex_string`). */
  getTexString(): string {
    return this.texString;
  }
  /** Sets the opacity of the parts that match `tex`; with `remainingOpacity`, the other parts
   * take that opacity first (Manim `set_opacity_by_tex`). */
  setOpacityByTex(tex: string, opacity = 0.5, remainingOpacity?: number, opts: TexMatch = {}): this {
    if (remainingOpacity !== undefined) this.setOpacity(remainingOpacity);
    for (const part of this.getPartsByTex(tex, opts).submobjects) part.setOpacity(opacity);
    return this;
  }
  /** Sorts the parts by their LaTeX (Manim `sort_alphabetically`). */
  sortAlphabetically(): this {
    const parts = this.submobjects.map((part, i) => ({ part, tex: this.#texStrings[i] ?? "" }));
    parts.sort((a, b) => (a.tex < b.tex ? -1 : a.tex > b.tex ? 1 : 0));
    this.remove(...parts.map((p) => p.part));
    this.add(...parts.map((p) => p.part));
    this.#texStrings = parts.map((p) => p.tex);
    return this;
  }

  override copy(): MathTexMobject {
    return new MathTexMobject(raw(this).copy(), this.texStrings, this.texString);
  }
  /** The parts whose LaTeX contains `tex` (or is `tex`), as a VGroup. */
  getPartsByTex(tex: string, opts: TexMatch = {}): Mobject {
    const { substring = true, caseSensitive = true } = opts;
    const fold = (s: string): string => (caseSensitive ? s : s.toLowerCase());
    const parts = this.submobjects.filter((_, i) => {
      const own = fold(this.texStrings[i] ?? "");
      return substring ? own.includes(fold(tex)) : own === fold(tex);
    });
    return VGroup(parts);
  }
  /** The first part whose LaTeX contains `tex`, or undefined (Manim `None`). */
  getPartByTex(tex: string, opts: TexMatch = {}): Mobject | undefined {
    return this.getPartsByTex(tex, opts).submobjects[0];
  }
  setColorByTex(tex: string, color: Color, opts: TexMatch = {}): this {
    for (const part of this.getPartsByTex(tex, opts).submobjects) part.setColor(color);
    return this;
  }
  setColorByTexToColorMap(texsToColorMap: Readonly<Record<string, Color>>, opts: TexMatch = {}): this {
    for (const [tex, color] of Object.entries(texsToColorMap)) this.setColorByTex(tex, color, opts);
    return this;
  }
  /** The index of `part` among the parts. */
  indexOfPart(part: Mobject): number {
    const i = this.submobjects.indexOf(part);
    if (i < 0) wrong("indexOfPart", "the Mobject is not a part of this formula");
    return i;
  }
  indexOfPartByTex(tex: string, opts: TexMatch = {}): number {
    const part = this.getPartByTex(tex, opts);
    if (part === undefined) {
      return wrong(
        "indexOfPartByTex",
        `no part has ${JSON.stringify(tex)}`,
        `the parts are: ${this.texStrings.map((t) => JSON.stringify(t)).join(", ")}`,
      );
    }
    return this.indexOfPart(part);
  }
}

/** A formula as a type: what MathTex and Tex return. */
export type MathTex = MathTexMobject;
/** What Tex returns. */
export type Tex = MathTexMobject;

function formula(name: "MathTex" | "Tex", strings: readonly string[], opts: TexOptions): MathTexMobject {
  const text = name === "Tex";
  const {
    fontSize = 48,
    color = WHITE,
    argSeparator = text ? "" : " ",
    substringsToIsolate = [],
    texToColorMap = {},
  } = opts;
  if (!Number.isFinite(fontSize)) wrong(name, `fontSize must be a finite number; got ${String(fontSize)}`);
  const texStrings = texParts(strings, [...substringsToIsolate, ...Object.keys(texToColorMap)]);
  const glyphs = texGlyphs(name, texStrings, argSeparator, fontSize);
  const handle = engine.tex(name, glyphs, color);
  const f = new MathTexMobject(handle, texStrings, texStrings.join(argSeparator));
  return f.setColorByTexToColorMap(texToColorMap);
}

function texArguments(args: readonly (string | TexOptions)[]): [string[], TexOptions] {
  const [strings, o] = split<string, TexOptions>(args);
  return [strings, o ?? {}];
}

/** Math-mode LaTeX (Manim `MathTex`), drawn by MathJax: `MathTex("a^2", "+", "b^2", { fontSize })`. */
export function MathTex(...args: (string | TexOptions)[]): MathTexMobject {
  const [strings, o] = texArguments(args);
  return formula("MathTex", strings, o);
}
/** Text-mode LaTeX (Manim `Tex`): math goes between `$` signs. */
export function Tex(...args: (string | TexOptions)[]): MathTexMobject {
  const [strings, o] = texArguments(args);
  return formula("Tex", strings, o);
}

/** Mobjects of rest arguments: arrays nest to any depth. */
export type Mobjects = Mobject | readonly Mobjects[];

export function VGroup(...items: Mobjects[]): Mobject {
  return wrap(engine.vGroup(mobjects(items)));
}
/** Points of rest arguments: points, or arrays of them nested to any depth. */
export type Points = Point | readonly Points[];

export function points(items: readonly Points[]): Point[] {
  const out: Point[] = [];
  const walk = (v: Points): void => {
    if (isPoint(v)) out.push(v);
    else for (const x of v) walk(x);
  };
  items.forEach(walk);
  return out;
}

/** `Polygon(...vertices, opts)`: the vertices are points or arrays of points. */
export function Polygon(...args: (Points | StyleOptions)[]): Mobject {
  const [vertices, style] = split<Points, StyleOptions>(args);
  return shape(() => engine.polygon(points(vertices)), style);
}
/** An open polyline through `points` (not in Manim): `Polyline(...points, opts)`. */
export function Polyline(...args: (Points | StyleOptions)[]): Mobject {
  const [items, style] = split<Points, StyleOptions>(args);
  return shape(() => engine.polyline(points(items)), style);
}
export function Rectangle(opts: StyleOptions & { width?: number; height?: number } = {}): Mobject {
  const { width = 4, height = 2, ...style } = opts;
  return shape(() => engine.rectangle(width, height), style);
}
export function RoundedRectangle(
  opts: StyleOptions & { width?: number; height?: number; cornerRadius?: number } = {},
): Mobject {
  const { width = 4, height = 2, cornerRadius = 0.5, ...style } = opts;
  return shape(() => engine.roundedRectangle(width, height, cornerRadius), style);
}
export function Square(opts: StyleOptions & { sideLength?: number } = {}): Mobject {
  const { sideLength = 2, ...style } = opts;
  return shape(() => engine.square(sideLength), style);
}
/** An arc of `radius` about `arcCenter`, counter-clockwise from `startAngle` by `angle`. */
export function Arc(
  opts: StyleOptions & { radius?: number; startAngle?: number; angle?: number; arcCenter?: Point } = {},
): Mobject {
  const { radius = 1, startAngle = 0, angle = TAU / 4, arcCenter = ORIGIN, ...style } = opts;
  return shape(() => engine.arc(radius, startAngle, angle), style).shift(arcCenter);
}
export function Circle(opts: StyleOptions & { radius?: number } = {}): Mobject {
  const { radius = 1, ...style } = opts;
  return shape(() => engine.circle(radius), style);
}
/** A filled dot: Manim's `fillOpacity` 1 and `strokeWidth` 0. */
export function Dot(point: Point = ORIGIN, opts: StyleOptions & { radius?: number } = {}): Mobject {
  const { radius = 0.08, ...style } = opts;
  return shape(() => engine.dot(point, radius, WHITE), style);
}
export function Ellipse(opts: StyleOptions & { width?: number; height?: number } = {}): Mobject {
  const { width = 2, height = 1, ...style } = opts;
  return shape(() => engine.ellipse(width, height), style);
}
/** A filled ring piece: Manim's `fillOpacity` 1 and `strokeWidth` 0. */
export function AnnularSector(
  opts: StyleOptions & { innerRadius?: number; outerRadius?: number; angle?: number; startAngle?: number } = {},
): Mobject {
  const { innerRadius = 1, outerRadius = 2, angle = TAU / 4, startAngle = 0, ...style } = opts;
  return shape(() => engine.annularSector(innerRadius, outerRadius, angle, startAngle), style);
}
export function RegularPolygon(n = 6, opts: StyleOptions = {}): Mobject {
  return shape(() => engine.regularPolygon(n), opts);
}
export function Triangle(opts: StyleOptions = {}): Mobject {
  return shape(() => engine.triangle(), opts);
}
export function Star(n = 5, opts: StyleOptions & { outerRadius?: number } = {}): Mobject {
  const { outerRadius = 1, ...style } = opts;
  return shape(() => engine.star(n, outerRadius), style);
}
/** A line from `start` to `end`. `buff` leaves a gap at both ends; `pathArc` bends it into an
 * arc of that angle (counter-clockwise for a positive angle). */
export function Line(
  start: Point = LEFT,
  end: Point = RIGHT,
  opts: StyleOptions & { buff?: number; pathArc?: number } = {},
): Mobject {
  const { buff = 0, pathArc = 0, ...style } = opts;
  return shape(() => engine.line(start, end, buff, pathArc), style);
}
export function CubicBezier(
  startAnchor: Point,
  startHandle: Point,
  endHandle: Point,
  endAnchor: Point,
  opts: StyleOptions = {},
): Mobject {
  return shape(() => engine.cubicBezier(startAnchor, startHandle, endHandle, endAnchor), opts);
}
/** The options of DashedVMobject (Manim's keyword arguments). */
export interface DashedVMobjectOptions {
  numDashes?: number;
  /** The share of the length that the dashes cover. */
  dashedRatio?: number;
  /** Moves the dashes along the path, in periods (dash and gap). */
  dashOffset?: number;
  /** As in Manim, the style of `vmobject` replaces it. */
  color?: Color;
  /** True: the dashes have the same length. False: proportions count curves. */
  equalLengths?: boolean;
}

/** `vmobject` as dashes (Manim `DashedVMobject`), in the style of `vmobject`. */
export function DashedVMobject(vmobject: Mobject, opts: DashedVMobjectOptions = {}): Mobject {
  const { numDashes = 15, dashedRatio = 0.5, dashOffset = 0, equalLengths = true } = opts;
  if (!Number.isSafeInteger(numDashes) || numDashes < 0) {
    wrong("DashedVMobject", `numDashes must be a whole number; got ${String(numDashes)}`);
  }
  return wrap(engine.dashed(raw(vmobject), numDashes, dashedRatio, dashOffset, equalLengths));
}
/** Manim's `DashedLine`; `numDashes` sets the count directly (not in Manim). */
export function DashedLine(
  start: Point = LEFT,
  end: Point = RIGHT,
  opts: StyleOptions & { dashLength?: number; numDashes?: number } = {},
): Mobject {
  const { dashLength = 0.05, numDashes, ...style } = opts;
  const n = numDashes ?? Math.max(2, Math.ceil((norm(sub(end, start)) / dashLength) * 0.5));
  return shape(() => engine.dashedLine(start, end, n), style);
}

function arrowOptions(o: Partial<ArrowOptions>, buff: number): ArrowOptions {
  return {
    color: o.color ?? WHITE,
    strokeWidth: o.strokeWidth ?? 6,
    buff: o.buff ?? buff,
    tipLength: o.tipLength ?? 0.35,
    maxTipLengthToLengthRatio: o.maxTipLengthToLengthRatio ?? 0.25,
    maxStrokeWidthToLengthRatio: o.maxStrokeWidthToLengthRatio ?? 5,
  };
}

export function Arrow(start: Point = LEFT, end: Point = RIGHT, opts: Partial<ArrowOptions> = {}): Mobject {
  return shape(() => engine.arrow(start, end, arrowOptions(opts, MED_SMALL_BUFF)));
}
export function DoubleArrow(start: Point = LEFT, end: Point = RIGHT, opts: Partial<ArrowOptions> = {}): Mobject {
  return shape(() => engine.doubleArrow(start, end, arrowOptions(opts, MED_SMALL_BUFF)));
}
export function Vector(direction: Point = RIGHT, opts: Partial<ArrowOptions> = {}): Mobject {
  return shape(() => engine.vector(direction, arrowOptions(opts, MED_SMALL_BUFF)));
}
export function BackgroundRectangle(
  mobject: Mobject,
  opts: { color?: Color; fillOpacity?: number; buff?: number } = {},
): Mobject {
  return shape(() =>
    engine.backgroundRectangle(raw(mobject), opts.color ?? BLACK, opts.fillOpacity ?? 0.75, opts.buff ?? 0),
  );
}
export function SurroundingRectangle(mobject: Mobject, opts: { color?: Color; buff?: number } = {}): Mobject {
  return shape(() => engine.surroundingRectangle(raw(mobject), opts.color ?? YELLOW, opts.buff ?? SMALL_BUFF));
}
/** The options of DecimalNumber and Integer (Manim's keyword arguments). */
export interface DecimalNumberOptions {
  numDecimalPlaces?: number;
  /** A `+` before positive numbers and zero. */
  includeSign?: boolean;
  /** Commas between groups of three digits (default true). */
  groupWithCommas?: boolean;
  /** Plain text after the number, such as `"%"` or `" kg"`. */
  unit?: string;
  /** The edge that stays in place when the value changes (default `m.LEFT`). */
  edgeToFix?: Point;
  fontSize?: number;
  color?: Color;
  /** The stroke width of the glyphs (default 0). */
  strokeWidth?: number;
  /** The fill opacity of the glyphs (default 1). */
  fillOpacity?: number;
}

/** A number that `setValue` changes: Manim's `DecimalNumber`. Its submobjects are the glyphs. */
export class DecimalNumberMobject extends Mobject {
  override copy(): DecimalNumberMobject {
    return new DecimalNumberMobject(raw(this).copy());
  }
  getValue(): number {
    return raw(this).getValue();
  }
  /** Draws `number` in place of the value, at the same size, with the edge `edgeToFix` in place. */
  setValue(number: number): this {
    raw(this).setValue(number);
    return this;
  }
  incrementValue(deltaT = 1): this {
    return this.setValue(this.getValue() + deltaT);
  }
}

/** A whole number: Manim's `Integer`. `getValue` rounds (half to even). */
export class IntegerMobject extends DecimalNumberMobject {
  override copy(): IntegerMobject {
    return new IntegerMobject(raw(this).copy());
  }
  override getValue(): number {
    const v = super.getValue();
    const r = Math.round(v);
    return Math.abs(v % 1) === 0.5 ? 2 * Math.round(v / 2) : r;
  }
}

/** A number as a type: what DecimalNumber returns. */
export type DecimalNumber = DecimalNumberMobject;
/** What Integer returns. */
export type Integer = IntegerMobject;

function numberSettings(label: string, o: DecimalNumberOptions, places: number): NumberSettings {
  const p = o.numDecimalPlaces ?? places;
  if (!Number.isSafeInteger(p) || p < 0 || p > 100) {
    wrong(label, `numDecimalPlaces must be a whole number from 0 to 100; got ${String(p)}`);
  }
  return {
    numDecimalPlaces: p,
    includeSign: o.includeSign ?? false,
    groupWithCommas: o.groupWithCommas ?? true,
    ...(o.unit === undefined ? {} : { unit: o.unit }),
    edgeToFix: o.edgeToFix ?? LEFT,
    fontSize: o.fontSize ?? 48,
    color: o.color ?? WHITE,
  };
}

/** A number in the house font (Manim `DecimalNumber`): `DecimalNumber(3.14159, { numDecimalPlaces: 3 })`. */
export function DecimalNumber(number = 0, opts: DecimalNumberOptions = {}): DecimalNumberMobject {
  const n = new DecimalNumberMobject(engine.decimalNumber(number, numberSettings("DecimalNumber", opts, 2)));
  return numberStyle(n, opts);
}

/** The stroke width and fill opacity of a number's glyphs; `setValue` keeps them. */
function numberStyle<T extends Mobject>(n: T, o: DecimalNumberOptions): T {
  if (o.strokeWidth !== undefined && o.strokeWidth !== 0) n.setStroke({ width: o.strokeWidth });
  if (o.fillOpacity !== undefined && o.fillOpacity !== 1) n.setFill({ opacity: o.fillOpacity });
  return n;
}
/** A whole number (Manim `Integer`): `DecimalNumber` with no decimal places. */
export function Integer(number = 0, opts: DecimalNumberOptions = {}): IntegerMobject {
  return numberStyle(new IntegerMobject(engine.decimalNumber(number, numberSettings("Integer", opts, 0))), opts);
}

/** `[min, max]` or `[min, max, step]` (the step defaults to 1). */
export type Range = readonly [number, number] | readonly [number, number, number];

function fullRange(r: Range): [number, number, number] {
  return [r[0], r[1], r[2] ?? 1];
}

/** The options of NumberLine (Manim's keyword arguments). */
export interface NumberLineOptions {
  /** `[min, max, step]`; the default is `[-7, 7, 1]`. */
  xRange?: Range;
  /** The length of the line. Without it, each unit is `unitSize` long. */
  length?: number;
  unitSize?: number;
  includeTicks?: boolean;
  /** Half the height of a tick. */
  tickSize?: number;
  numbersWithElongatedTicks?: readonly number[];
  longerTickMultiple?: number;
  excludeOriginTick?: boolean;
  /** The angle of the line, in radians. */
  rotation?: number;
  strokeWidth?: number;
  color?: Color;
  includeTip?: boolean;
  tipWidth?: number;
  tipHeight?: number;
  /** A number at each tick. */
  includeNumbers?: boolean;
  /** The size of the numbers. */
  fontSize?: number;
  labelDirection?: Point;
  lineToNumberBuff?: number;
  /** Manim's `decimal_number_config`: only `numDecimalPlaces` (the default comes from the step). */
  decimalNumberConfig?: { numDecimalPlaces?: number };
  numbersToExclude?: readonly number[];
  /** Numbers at these values instead of at the ticks. */
  numbersToInclude?: readonly number[];
}

/** Manim's `_decimal_places_from_step`: the digits after the point of the step. */
function placesOf(step: number): number {
  const s = String(step);
  return s.includes(".") ? (s.split(".")[1]?.length ?? 0) : 0;
}

/** A number line: Manim's `NumberLine`. Its own path is the line; its submobjects are the
 * ticks, the numbers and the tip (with `includeTip`). */
export class NumberLineMobject extends Mobject {
  /** `[min, max, step]` (Manim `x_range`). */
  readonly xRange: readonly [number, number, number];

  constructor(handle: RawMobject, xRange: readonly [number, number, number]) {
    super(handle);
    this.xRange = xRange;
  }
  override copy(): NumberLineMobject {
    return new NumberLineMobject(raw(this).copy(), this.xRange);
  }
  /** The point of `number` on the line (Manim `number_to_point`). */
  numberToPoint(number: number): Point {
    const [min, max] = this.xRange;
    return lerp(this.getStart(), this.getEnd(), (number - min) / (max - min));
  }
  n2p(number: number): Point {
    return this.numberToPoint(number);
  }
  /** The number at `point`, projected on the line (Manim `point_to_number`). */
  pointToNumber(point: Point): number {
    const [min, max] = this.xRange;
    const start = this.getStart();
    const v = sub(this.getEnd(), start);
    const d = sub(point, start);
    return min + ((d[0] * v[0] + d[1] * v[1]) / (v[0] * v[0] + v[1] * v[1])) * (max - min);
  }
  p2n(point: Point): number {
    return this.pointToNumber(point);
  }
  /** Frame units for one unit of the line. */
  getUnitSize(): number {
    return this.getLength() / (this.xRange[1] - this.xRange[0]);
  }
  /** The ticks (Manim `ticks`). */
  get ticks(): Mobject {
    return this.#child(0);
  }
  /** The numbers (Manim `numbers`); empty without numbers. */
  get numbers(): Mobject {
    return this.#child(1);
  }
  /** The tip, or undefined without `includeTip`. */
  get tip(): Mobject | undefined {
    return this.submobjects[2];
  }
  #child(i: number): Mobject {
    return this.submobjects[i] ?? wrong("NumberLine", "the number line has lost its parts");
  }
}

/** A number line as a type: what NumberLine returns. */
export type NumberLine = NumberLineMobject;

/** A number line (Manim `NumberLine`): `NumberLine({ xRange: [0, 10, 2], length: 8, includeNumbers: true })`. */
export function NumberLine(opts: NumberLineOptions = {}): NumberLineMobject {
  const xRange = fullRange(opts.xRange ?? [-7, 7, 1]);
  const places = opts.decimalNumberConfig?.numDecimalPlaces ?? placesOf(xRange[2]);
  if (!Number.isSafeInteger(places) || places < 0 || places > 100) {
    wrong(
      "NumberLine",
      `decimalNumberConfig.numDecimalPlaces must be a whole number from 0 to 100; got ${String(places)}`,
    );
  }
  const handle = engine.numberLine({
    xRange,
    ...(opts.length === undefined ? {} : { length: opts.length }),
    unitSize: opts.unitSize ?? 1,
    includeTicks: opts.includeTicks ?? true,
    tickSize: opts.tickSize ?? 0.1,
    numbersWithElongatedTicks: Float64Array.from(opts.numbersWithElongatedTicks ?? []),
    longerTickMultiple: opts.longerTickMultiple ?? 2,
    excludeOriginTick: opts.excludeOriginTick ?? false,
    rotation: opts.rotation ?? 0,
    strokeWidth: opts.strokeWidth ?? 2,
    color: opts.color ?? WHITE,
    includeTip: opts.includeTip ?? false,
    tipWidth: opts.tipWidth ?? 0.35,
    tipHeight: opts.tipHeight ?? 0.35,
    includeNumbers: opts.includeNumbers ?? false,
    fontSize: opts.fontSize ?? 36,
    labelDirection: opts.labelDirection ?? DOWN,
    lineToNumberBuff: opts.lineToNumberBuff ?? MED_SMALL_BUFF,
    numDecimalPlaces: places,
    numbersToExclude: Float64Array.from(opts.numbersToExclude ?? []),
    ...(opts.numbersToInclude === undefined ? {} : { numbersToInclude: Float64Array.from(opts.numbersToInclude) }),
  });
  return new NumberLineMobject(handle, xRange);
}

/** The options of Axes (Manim's keyword arguments). */
export interface AxesOptions {
  /** The default is `[-7, 7, 1]`. */
  xRange?: Range;
  /** The default is `[-4, 4, 1]`. */
  yRange?: Range;
  /** The default is 12. */
  xLength?: number;
  /** The default is 6. */
  yLength?: number;
  /** NumberLine options for both axes. */
  axisConfig?: NumberLineOptions;
  xAxisConfig?: NumberLineOptions;
  yAxisConfig?: NumberLineOptions;
  /** A tip at the end of each axis (default true). */
  tips?: boolean;
}

/** Manim's `_origin_shift`: the number of an axis that is at the origin of the axes. */
function originShift(r: readonly [number, number, number]): number {
  return r[0] > 0 ? r[0] : r[1] < 0 ? r[1] : 0;
}

/** NumPy's `arange(start, stop, step)`. */
function arange(start: number, stop: number, step: number): number[] {
  const n = step > 0 && stop > start ? Math.ceil((stop - start) / step) : 0;
  return Array.from({ length: n }, (_, i) => start + i * step);
}

/** Manim's `shift_onto_screen`: moves an edge that is out of the frame onto it. */
function shiftOntoScreen(mobject: Mobject, buff: number): void {
  for (const v of [UP, DOWN, LEFT, RIGHT]) {
    const half = (v[0] === 0 ? FRAME_HEIGHT : FRAME_WIDTH) / 2;
    const edge = mobject.getCriticalPoint(v);
    if (edge[0] * v[0] + edge[1] * v[1] > half - buff) mobject.toEdge(v, { buff });
  }
}

/** The NumberLine of an axis node: the one that Axes made, while it lives, or a new one (a copy). */
function axisOf(h: RawMobject, range: readonly [number, number, number]): NumberLineMobject {
  const w = wrap(h);
  return w instanceof NumberLineMobject ? w : new NumberLineMobject(h, range);
}

/** Two number lines: Manim's `Axes`. Its submobjects are the x axis and the y axis. */
export class AxesMobject extends Mobject {
  readonly xRange: readonly [number, number, number];
  readonly yRange: readonly [number, number, number];
  /** The x axis (Manim `x_axis`). */
  readonly xAxis: NumberLineMobject;
  /** The y axis (Manim `y_axis`). */
  readonly yAxis: NumberLineMobject;

  /** `handle` is a new node whose two children are new axes. */
  constructor(
    handle: RawMobject,
    xRange: readonly [number, number, number],
    yRange: readonly [number, number, number],
  ) {
    super(handle);
    this.xRange = xRange;
    this.yRange = yRange;
    const [x, y] = handle.children();
    if (x === undefined || y === undefined) wrong("Axes", "the axes have lost an axis");
    this.xAxis = axisOf(x, xRange);
    this.yAxis = axisOf(y, yRange);
  }
  override copy(): AxesMobject {
    return new AxesMobject(raw(this).copy(), this.xRange, this.yRange);
  }
  getXAxis(): NumberLineMobject {
    return this.xAxis;
  }
  getYAxis(): NumberLineMobject {
    return this.yAxis;
  }
  /** The point of the coordinates (0, 0), or of the nearest corner when 0 is out of range. */
  getOrigin(): Point {
    return this.coordsToPoint(0, 0);
  }
  /** The point of the coordinates `(x, y)` (Manim `coords_to_point`). */
  coordsToPoint(x: number, y: number): Point {
    const xAxis = this.xAxis;
    const origin = xAxis.n2p(originShift(this.xRange));
    return add(xAxis.n2p(x), sub(this.yAxis.n2p(y), origin));
  }
  c2p(x: number, y: number): Point {
    return this.coordsToPoint(x, y);
  }
  /** The coordinates of `point` (Manim `point_to_coords`). */
  pointToCoords(point: Point): [number, number] {
    return [this.xAxis.p2n(point), this.yAxis.p2n(point)];
  }
  p2c(point: Point): [number, number] {
    return this.pointToCoords(point);
  }
  /** The graph of `f` (Manim `plot`): a smooth curve through samples of `f`, 10 for each
   * step of `xRange` (or every `xRange[2]` with a step). */
  plot(f: (x: number) => number, opts: { xRange?: Range; color?: Color; strokeWidth?: number } = {}): Mobject {
    const t: [number, number, number] = [...this.xRange];
    const r = opts.xRange;
    if (r !== undefined) {
      t[0] = r[0];
      t[1] = r[1];
      if (r[2] !== undefined) t[2] = r[2];
    }
    if (r === undefined || r.length < 3) t[2] /= 10;
    const samples = [...arange(t[0], t[1], t[2]), t[1]].map((x) => this.c2p(x, f(x)));
    const graph = Polyline(samples).setPointsSmoothly(samples);
    if (opts.color !== undefined) graph.setColor(opts.color);
    if (opts.strokeWidth !== undefined) graph.setStroke({ width: opts.strokeWidth });
    return graph;
  }
  /** A label at the right end of the x axis (Manim `get_x_axis_label`): a string is a `MathTex`. */
  getXAxisLabel(
    label: string | number | Mobject,
    opts: { edge?: Point; direction?: Point; buff?: number } = {},
  ): Mobject {
    return axisLabel(label, this.xAxis, opts.edge ?? UR, opts.direction ?? UR, opts.buff ?? SMALL_BUFF);
  }
  /** A label at the top of the y axis (Manim `get_y_axis_label`). */
  getYAxisLabel(
    label: string | number | Mobject,
    opts: { edge?: Point; direction?: Point; buff?: number } = {},
  ): Mobject {
    return axisLabel(label, this.yAxis, opts.edge ?? UR, opts.direction ?? [1, 0.5], opts.buff ?? SMALL_BUFF);
  }
  /** Both labels, as a VGroup (Manim `get_axis_labels`). */
  getAxisLabels(xLabel: string | number | Mobject = "x", yLabel: string | number | Mobject = "y"): Mobject {
    return VGroup(this.getXAxisLabel(xLabel), this.getYAxisLabel(yLabel));
  }
}

function axisLabel(
  label: string | number | Mobject,
  axis: Mobject,
  edge: Point,
  direction: Point,
  buff: number,
): Mobject {
  const mobject = label instanceof Mobject ? label : MathTex(String(label));
  mobject.nextTo(axis.getEdgeCenter(edge), direction, { buff });
  shiftOntoScreen(mobject, MED_SMALL_BUFF);
  return mobject;
}

/** Axes as a type: what Axes returns. */
export type Axes = AxesMobject;

/** Two number lines that cross at the origin (Manim `Axes`): `Axes({ xRange: [0, 10, 1], yRange: [0, 100, 10] })`. */
export function Axes(opts: AxesOptions = {}): AxesMobject {
  const xRange = fullRange(opts.xRange ?? [-7, 7, 1]);
  const yRange = fullRange(opts.yRange ?? [-4, 4, 1]);
  const common: NumberLineOptions = { includeTip: opts.tips ?? true, numbersToExclude: [0], ...opts.axisConfig };
  const axis = (range: [number, number, number], own: NumberLineOptions, length: number): NumberLineMobject => {
    const line = NumberLine({ ...common, ...own, xRange: range, length, excludeOriginTick: true });
    return line.shift(mul(line.n2p(originShift(range)), -1));
  };
  const xAxis = axis(xRange, { ...opts.xAxisConfig }, opts.xLength ?? 12);
  const yAxis = axis(yRange, { rotation: PI / 2, labelDirection: LEFT, ...opts.yAxisConfig }, opts.yLength ?? 6);
  const axes = new AxesMobject(engine.vGroup([raw(xAxis), raw(yAxis)]), xRange, yRange);
  return axes.shift(mul(axes.c2p((xRange[0] + xRange[1]) / 2, (yRange[0] + yRange[1]) / 2), -1));
}

/** Rebuilt by `make` on every frame. */
export function alwaysRedraw(make: () => Mobject): Mobject {
  const id = register(() => {
    engine.redrawn(raw(make()));
  });
  return shape(() => engine.alwaysRedraw(id));
}

// --- chapters --------------------------------------------------------------------------

const ROW = Symbol("aula.row");

/** The notes of a paragraph: plain data that a kit gives and `aula timeline` prints, in order. */
export type Notes = Readonly<Record<string, string | readonly string[]>>;

/** A paragraph of the chapter's text, for a kit check: its place, its says and moves, its
 * index in the chapter (from 0), its notes, and what was on screen while it played. */
export interface CheckedParagraph extends Omit<RawParagraphText, "notes"> {
  index: number;
  notes: Notes;
  /** What was on screen while the paragraph played: one instant for each animation that changes it, with the
   * texts (`m.Text`, not `m.Code` or `m.MathTex`) and the dashed shapes on screen at its end,
   * each with the line of the call that first showed it and its bounds at that instant. The
   * moves run only when the chapter is drawn: when it is only read, there are no instants. */
  screen: Screen;
}

/** The chapter's text, for a kit check, with the chapter's number (from 1) and the number of
 * chapters of the project. */
export interface CheckedChapter extends RawChapterText {
  number: number;
  count: number;
}

/** One kit finding: a warning that `aula check` prints. */
export interface Finding {
  message: string;
  /** The default is the line of the paragraph. */
  at?: Location;
}

/** A kit's rules on one paragraph: aula calls it one time, when the rows are complete. */
export type Check = (p: CheckedParagraph, chapter: CheckedChapter) => Finding[];

/** A call site: the file (a path), line and column. */
type Site = Location;

type RowData =
  | {
      readonly kind: "paragraph";
      readonly sites: readonly Site[];
      readonly notes: Notes;
      readonly check: Check | undefined;
    }
  | { readonly kind: "say"; readonly sites: readonly Site[]; readonly text: string }
  | {
      readonly kind: "show";
      readonly sites: readonly Site[];
      readonly note: string;
      readonly move: ((s: Scene) => void) | undefined;
    };

/** One row of a chapter: `paragraph(…)`, ``say`text` `` or ``show`note`(move)``. */
export interface Row {
  readonly [ROW]: RowData;
}

/** ``show`note` ``: an open move (no animation yet). Called with its move function, it returns
 * the move: ``show`note`((s) => { … })``. */
export interface OpenMove extends Row {
  (move: (s: Scene) => void): Row;
}

/** The fields of `defineChapter`: one chapter of a project. */
export interface ChapterFields {
  /** The `##` heading, spoken first. */
  heading: string;
  /** The one recurring picture that the chapter is built on. */
  metaphor: string;
  /** Makes the objects of the chapter and returns its rows in time order. aula calls it for
   * each run, and it must return the same rows each time. */
  rows: () => Row[];
}

/** What `defineChapter` returns. */
export interface ChapterDefinition extends Readonly<ChapterFields> {
  /** The defineChapter call (an absolute file path, line and column). */
  readonly place: Location;
}

/** The file of a call site: a path (the URL's query and fragment dropped). */
function sitePath(scriptName: string): string {
  if (!scriptName.startsWith("file:")) return scriptName;
  const url = new URL(scriptName);
  return decodeURIComponent(url.pathname);
}

/** The call stack of the caller: its function first. */
function sites(): Site[] {
  return getCallSites()
    .slice(1)
    .map((site) => ({ file: sitePath(site.scriptName), line: site.lineNumber, col: site.columnNumber }));
}

/** The place of the `define*` call that called this function. */
function definePlace(): Location {
  return sites()[2] ?? { file: "", line: 0, col: 0 };
}

/** `export default defineChapter({ heading, metaphor, rows: () => [ … ] })`: one chapter.
 * Makes no engine call. */
export function defineChapter(fields: ChapterFields): ChapterDefinition {
  const place = definePlace();
  return { ...fields, place };
}

const PROJECT = Symbol("aula.project");

/** The fields of `defineProject`: one project. */
export interface ProjectFields {
  /** The project title: the title card (chapter 0) and, as a slug, the project's name. */
  title: string;
  /** The storyboard header: recurring objects, symbols and colour rules. */
  storyboard?: string;
  /** The chapters, in order: the default exports of their chapter modules. */
  chapters: readonly ChapterDefinition[];
}

/** What `defineProject` returns. */
export interface ProjectDefinition extends Required<ProjectFields> {
  readonly [PROJECT]: true;
  /** The defineProject call (an absolute file path, line and column). */
  readonly place: Location;
}

/** `export default defineProject({ title, storyboard, chapters })`: one
 * project. Makes no engine call. */
export function defineProject(fields: ProjectFields): ProjectDefinition {
  const place = definePlace();
  return { [PROJECT]: true, storyboard: "", ...fields, place };
}

/** True for a value that defineProject made. */
export function isProjectDefinition(v: unknown): v is ProjectDefinition {
  return typeof v === "object" && v !== null && PROJECT in v;
}

/** True while a move runs: a row made then is an error. */
let moving = false;

function row(name: string, data: (sites: Site[]) => RowData): Row {
  if (moving) {
    fault(
      `${name}: called while a move runs`,
      "rows are the items of the list that rows returns; a move only changes the picture",
    );
  }
  return { [ROW]: data(sites()) };
}

/** Starts a paragraph: one narration cue. `notes` is plain data that `aula timeline` prints
 * under the paragraph. `check` is for kits: aula calls it one time, when the rows are complete,
 * and reports its findings. */
export function paragraph(notes: Notes = {}, check?: Check): Row {
  return row("paragraph", (s) => ({ kind: "paragraph", sites: s, notes, check }));
}

/** The text of a row tag (`name` is the tag): one template with no `${…}`, no invalid escape
 * and no line break. Throws a AulaError at the row. A kit's own row tag calls it. */
export function tagText(name: string, strings: TemplateStringsArray): string {
  if (strings.length !== 1) {
    fault(`${name}: write the text as it is, with no \${…}`, "the text in the source is the text that is spoken");
  }
  const text = strings[0];
  if (text === undefined) {
    fault(`${name}: the text has an invalid escape`, "escape only a backtick, a backslash and ${ with a backslash");
  }
  if (/[\r\n]/.test(text)) {
    fault(`${name}: write the text on one line`, "a row's text stays on the line of its call");
  }
  return text;
}

/** ``say`text` ``: the next words of the narration. */
export function say(strings: TemplateStringsArray): Row {
  const text = tagText("say", strings);
  return row("say", (s) => ({ kind: "say", sites: s, text }));
}

/** ``show`note` ``: an open move. ``show`note`((s) => { … })``: a move. The note says what
 * changes on screen, and the move changes it, on the first word of the `say` above it.
 * ``show`note`(() => {})`` is a hold. */
export function show(strings: TemplateStringsArray): OpenMove {
  const note = tagText("show", strings);
  const { sites: at } = row("show", (s) => ({ kind: "show", sites: s, note, move: undefined }))[ROW];
  const close = (move: (s: Scene) => void): Row => ({ [ROW]: { kind: "show", sites: at, note, move } });
  return Object.assign(close, { [ROW]: { kind: "show", sites: at, note, move: undefined } as const });
}

/** The scene of a move, as `self` in a Manim `construct`: the picture calls. */
export class Scene {
  readonly #raw: RawChapter;
  readonly #file: string;
  readonly #name: string;
  readonly #warnings: Diagnostic[] = [];

  constructor(handle: RawChapter, file: string, name: string) {
    this.#raw = handle;
    this.#file = file;
    this.#name = name;
  }

  /** The place of the calling line: the first call site in the chapter file. */
  #place(): Location {
    return placeIn(sites(), this.#file, this.#name);
  }

  /** Plays animations together (Manim `self.play`) until the longest ends. `runTime`,
   * `rateFunc` and `lagRatio` replace the values of every animation, as in Manim. */
  play(...args: (Animations | { runTime?: number; rateFunc?: RateFunc; lagRatio?: number })[]): void {
    const at = this.#place();
    const [items, o = {}] = split<Animations, { runTime?: number; rateFunc?: RateFunc; lagRatio?: number }>(args);
    const list = animations("s.play", items);
    for (const a of list) {
      if (o.rateFunc !== undefined) a.setRateFunc(rateFunc(o.rateFunc));
      if (o.lagRatio !== undefined) a.setLagRatio(o.lagRatio);
    }
    this.#raw.play(at, list, o.runTime);
  }
  add(...items: Mobjects[]): void {
    for (const r of mobjects(items)) {
      this.#raw.add(r);
    }
  }
  remove(...items: Mobjects[]): void {
    for (const r of mobjects(items)) {
      this.#raw.remove(r);
    }
  }
  /** Moves the mobjects to the front, in order (Manim `self.bring_to_front`, the same as
   * `add`). A mobject that is not on the stage is added. */
  bringToFront(...items: Mobjects[]): void {
    this.add(...items);
  }
  /** Moves the mobjects to the back, in order (Manim `self.bring_to_back`). A mobject that is
   * not on the stage is added at the back. */
  bringToBack(...items: Mobjects[]): void {
    this.#raw.bringToBack(mobjects(items));
  }
  /** Holds the picture for `duration` seconds (Manim `self.wait`). */
  wait(duration = 1): void {
    const at = this.#place();
    this.#raw.wait(at, duration);
  }
  /** Fades everything except the docked heading and `keep` (a new canvas). */
  fadeAll(opts: { keep?: Mobjects } = {}): void {
    const at = this.#place();
    const keep = mobjects([opts.keep ?? []]);
    this.#raw.fadeAll(at, keep);
  }
  /** Everything on screen except the docked heading, as one group. */
  canvas(): Mobject {
    return wrap(this.#raw.canvas());
  }
  /** A kit finding on the picture: a warning with `message`, at the calling line or at `at`.
   * `aula check` reports it. */
  warn(message: string, at?: Location): void {
    const location = at ?? this.#place();
    this.#warnings.push({ severity: "warning", message, location, stack: [], related: [] });
  }
  /** The kit findings so far. */
  get warnings(): readonly Diagnostic[] {
    return this.#warnings;
  }
  /** Seconds since the chapter start. */
  get time(): number {
    return this.#raw.time();
  }
}

/** The place in chapter file `file` of a row or a call: the first of `sites` in it. */
function placeIn(all: readonly Site[], file: string, name: string): Location {
  const site = all.find((s) => s.file === file);
  return site === undefined ? { file: name, line: 0, col: 0 } : { ...site, file: name };
}

/** Where a chapter runs: its number (from 1), the number of chapters of the project, and its
 * file as diagnostics name it. */
export interface ChapterSlot {
  number: number;
  count: number;
  file: string;
}

/** The rows of a chapter: a new call of its `rows`. */
function rowsOf(chapter: ChapterDefinition): RowData[] {
  return chapter.rows().map((r) => r[ROW]);
}

/** The notes in the engine's form: each key with its values, in the record's order. */
function noteList(notes: Notes): { key: string; values: string[] }[] {
  return Object.entries(notes).map(([key, v]) => ({ key, values: typeof v === "string" ? [v] : [...v] }));
}

/** Gives the rows to the engine in order; with a scene, it runs each move after its `show`.
 * With a scene, it stops at the first paragraph that the narration does not cover (a partial
 * render): the moves after it do not run. */
function write(
  handle: RawChapter,
  chapter: ChapterDefinition,
  rows: readonly RowData[],
  name: string,
  scene?: Scene,
): void {
  const file = chapter.place.file;
  const narrated = scene === undefined ? Infinity : handle.narratedParagraphs();
  let paragraphs = 0;
  handle.header({ ...chapter.place, file: name }, chapter.heading, chapter.metaphor);
  for (const r of rows) {
    const at = placeIn(r.sites, file, name);
    if (r.kind === "paragraph") {
      paragraphs += 1;
      if (paragraphs > narrated) return;
      handle.paragraph(at, noteList(r.notes));
    } else if (r.kind === "say") {
      handle.say(at, r.text);
    } else if (r.move === undefined) {
      handle.open(at, r.note);
    } else {
      handle.show(at, r.note);
      if (scene !== undefined) {
        moving = true;
        try {
          r.move(scene);
        } finally {
          moving = false;
        }
      }
    }
  }
}

/** The findings of the paragraph checks on the complete text and on what was on screen
 * (`screens`, one for each paragraph; none when the chapter is only read). A finding that
 * repeats one before it (the same message at the same place) is dropped. */
function findings(
  rows: readonly RowData[],
  text: RawChapterText,
  number: number,
  count: number,
  screens: readonly Screen[] = [],
): Diagnostic[] {
  const chapter: CheckedChapter = { ...text, number, count };
  const out: Diagnostic[] = [];
  const seen = new Set<string>();
  let index = -1;
  for (const r of rows) {
    if (r.kind !== "paragraph") continue;
    index += 1;
    const p = text.paragraphs[index];
    if (r.check === undefined || p === undefined) continue;
    const screen = screens[index] ?? { instants: [] };
    for (const f of r.check({ ...p, index, notes: r.notes, screen }, chapter)) {
      const location = f.at ?? p.place;
      const key = JSON.stringify([f.message, location]);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        severity: "warning",
        message: f.message,
        ...(location === undefined ? {} : { location }),
        stack: [],
        related: [],
      });
    }
  }
  return out;
}

/** The text of `rows`: a text-only engine chapter, finished. */
function textOf(
  chapter: ChapterDefinition,
  rows: readonly RowData[],
  theme: Theme,
  slot: ChapterSlot,
): { text: RawChapterText; problems: Diagnostic[] } {
  const handle = engine.Chapter.textPass(slot.number, slot.count + 1, theme);
  write(handle, chapter, rows, slot.file);
  handle.finish();
  return { text: handle.text(), problems: handle.problems() };
}

/** Reads a chapter: calls `rows` and no move. A chapter error is thrown (a AulaError, a WIT
 * `result` error or the JS error). */
export function readRows(
  chapter: ChapterDefinition,
  theme: Theme,
  slot: ChapterSlot,
): { text: RawChapterText; diagnostics: Diagnostic[] } {
  const rows = rowsOf(chapter);
  const { text, problems } = textOf(chapter, rows, theme, slot);
  return {
    text,
    diagnostics: [
      ...problems,
      ...takeCodeWarnings(chapter.place.file, slot.file),
      ...findings(rows, text, slot.number, slot.count),
    ],
  };
}

/** How a chapter is drawn against a narration. */
export interface Drawing {
  /** The narration meta (JSON text). */
  metaJson: string;
  /** The name of the Lottie animation. */
  name: string;
  fps: number;
  /** Run every check and draw no frames. */
  lint: boolean;
  /** Accept a narration of the first cues of the chapter only (`RenderOptions.partial`). */
  partial: boolean;
}

/** A drawn chapter: its text, its problems and lint findings, and its Lottie. */
export interface ChapterRun {
  /** Text problems that did not stop the chapter, kit findings and lint findings. */
  diagnostics: Diagnostic[];
  lottie: string;
  frames: number;
  chapterSeconds: number;
}

function finished(handle: RawChapter): ChapterRun {
  handle.finish();
  return {
    diagnostics: [...handle.problems(), ...handle.report()],
    lottie: handle.lottie(),
    frames: handle.frames(),
    chapterSeconds: handle.chapterSeconds(),
  };
}

/** Draws a chapter on the narration clock: calls `rows`, then each move in list order, on the
 * first word of its `say`. An open move holds the picture. A chapter error is thrown (a
 * AulaError, a WIT `result` error or the JS error). */
export function drawRows(chapter: ChapterDefinition, theme: Theme, slot: ChapterSlot, drawing: Drawing): ChapterRun {
  const rows = rowsOf(chapter);
  const { text } = textOf(chapter, rows, theme, slot);
  const handle = engine.Chapter.render(
    drawing.metaJson,
    theme,
    slot.number,
    drawing.name,
    drawing.fps,
    drawing.lint,
    drawing.partial,
    text,
  );
  const scene = new Scene(handle, chapter.place.file, slot.file);
  write(handle, chapter, rows, slot.file, scene);
  // A prefix draws only the narrated paragraphs: the others have empty screens.
  const prefix = handle.narratedParagraphs() < text.paragraphs.length;
  const run = finished(handle);
  run.diagnostics.push(
    ...takeCodeWarnings(chapter.place.file, slot.file),
    ...scene.warnings,
    ...(prefix ? [] : findings(rows, text, slot.number, slot.count, handle.screens())),
  );
  return run;
}

/** Draws chapter 0: the title card while the title is spoken. */
export function drawTitle(theme: Theme, drawing: Drawing): ChapterRun {
  const handle = engine.Chapter.render(
    drawing.metaJson,
    theme,
    0,
    drawing.name,
    drawing.fps,
    drawing.lint,
    drawing.partial,
    undefined,
  );
  handle.titleCard();
  return finished(handle);
}
