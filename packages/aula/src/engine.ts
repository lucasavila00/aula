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
  RateFunc,
  Chapter as RawChapter,
  Screen,
  Theme,
  Tracker as RawTracker,
  ArrowOptions,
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

export type { Screen, Shown } from "./generated/interfaces/aula-engine-engine.js";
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

export type { ArrowOptions, RateFunc, Theme };
export const linear: RateFunc = "linear";
export const smooth: RateFunc = "smooth";
export const rushInto: RateFunc = "rush-into";
export const rushFrom: RateFunc = "rush-from";
export const slowInto: RateFunc = "slow-into";
export const doubleSmooth: RateFunc = "double-smooth";
export const thereAndBack: RateFunc = "there-and-back";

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
function raw(m: Mobject): RawMobject {
  return m[RAW];
}

function isPoint(v: unknown): v is Point {
  return Array.isArray(v) && v.length === 2 && typeof v[0] === "number" && typeof v[1] === "number";
}

/** An argument error with Manim's name of the function. */
function wrong(label: string, message: string, hint?: string): never {
  return fault(`${label}: ${message}`, hint);
}

/** The Mobjects of rest arguments, arrays flattened. */
function mobjects(items: readonly Mobjects[]): RawMobject[] {
  return items.flatMap((v) => (v instanceof Mobject ? [raw(v)] : mobjects(v)));
}

/** One node of the picture tree. Handles of one node are different JS objects: compare
 * nodes with `a.id() === b.id()`. Methods that change it return it, so they chain. */
export class Mobject {
  readonly [RAW]: RawMobject;

  constructor(handle: RawMobject) {
    this[RAW] = handle;
  }

  // tree
  /** The children (Manim `submobjects`). */
  get submobjects(): Mobject[] {
    return raw(this)
      .children()
      .map((m) => new Mobject(m));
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
    return raw(this)
      .family()
      .map((m) => new Mobject(m));
  }
  /** True when `m` is this node or inside it. */
  contains(m: Mobject): boolean {
    return raw(this).contains(raw(m));
  }
  hasPoints(): boolean {
    return raw(this).hasPoints();
  }
  /** A stable identity while the node lives. */
  id(): number {
    return raw(this).id();
  }
  copy(): Mobject {
    return new Mobject(raw(this).copy());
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

  // placing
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
    raw(this).addUpdater(id, opts.callUpdater ?? false);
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

  /** Manim `set_rate_func`. */
  setRateFunc(rateFunc: RateFunc): this {
    this[ANIMATION].setRateFunc(rateFunc);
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
function split<T, O>(args: readonly (T | O)[]): [T[], O | undefined] {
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
  if (o.rateFunc !== undefined) h.setRateFunc(o.rateFunc);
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
  incrementValue(delta: number): this {
    return this.setValue(this.getValue() + delta);
  }
  /** `tracker.animate.setValue(v)` or `tracker.animate.incrementValue(d)`. */
  get animate(): { setValue(value: number): Animation; incrementValue(delta: number): Animation } {
    const t = this.#raw;
    return {
      setValue: (value) => new Animation(t.animateTo(value)),
      incrementValue: (delta) => new Animation(t.animateBy(delta)),
    };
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
function shape(make: () => RawMobject, style: StyleOptions = {}): Mobject {
  const m = new Mobject(make());
  if (style.color !== undefined) raw(m).setColor(style.color);
  raw(m).setFill(style.fillColor, style.fillOpacity);
  raw(m).setStroke(style.strokeColor, style.strokeWidth, style.strokeOpacity);
  return m;
}

/** House-font text. All on-screen words use Text. */
export function Text(
  text: string,
  opts: {
    fontSize?: number;
    color?: Color;
    weight?: typeof BOLD | typeof NORMAL;
    /** A colour for each occurrence of a substring, or for a slice `"[start:end]"` of the
     * text (spaces count). A later key wins where two overlap. */
    t2c?: Readonly<Record<string, Color>>;
  } = {},
): Mobject {
  const { fontSize = 48, color = WHITE, weight = NORMAL, t2c = {} } = opts;
  return new Mobject(engine.text(text, fontSize, color, weight === BOLD, Object.entries(t2c)));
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
  /** The LaTeX of each part (Manim `tex_strings`). */
  readonly texStrings: readonly string[];
  /** The whole LaTeX (Manim `tex_string`). */
  readonly texString: string;

  constructor(handle: RawMobject, texStrings: readonly string[], texString: string) {
    super(handle);
    this.texStrings = texStrings;
    this.texString = texString;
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
    const i = this.submobjects.findIndex((p) => p.id() === part.id());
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
  return new Mobject(engine.vGroup(mobjects(items)));
}
/** Points of rest arguments: points, or arrays of them nested to any depth. */
export type Points = Point | readonly Points[];

function points(items: readonly Points[]): Point[] {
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
export function DashedVMobject(mobject: Mobject, opts: { numDashes?: number } = {}): Mobject {
  return new Mobject(engine.dashed(raw(mobject), opts.numDashes ?? 15));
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
export function Brace(mobject: Mobject, direction: Point = DOWN): Mobject {
  return shape(() => engine.brace(raw(mobject), direction));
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
  /** The texts (`m.Text`, not `m.Code` or `m.MathTex`) and the dashed shapes on screen while
   * the paragraph played, each with the line of the call that first showed it. The moves run
   * only when the chapter is drawn: when it is only read, both lists are empty. */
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
      if (o.rateFunc !== undefined) a.setRateFunc(o.rateFunc);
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
    return new Mobject(this.#raw.canvas());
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

/** Gives the rows to the engine in order; with a scene, it runs each move after its `show`. */
function write(
  handle: RawChapter,
  chapter: ChapterDefinition,
  rows: readonly RowData[],
  name: string,
  scene?: Scene,
): void {
  const file = chapter.place.file;
  handle.header({ ...chapter.place, file: name }, chapter.heading, chapter.metaphor);
  for (const r of rows) {
    const at = placeIn(r.sites, file, name);
    if (r.kind === "paragraph") {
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
    const screen = screens[index] ?? { texts: [], dashed: [] };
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
    text,
  );
  const scene = new Scene(handle, chapter.place.file, slot.file);
  write(handle, chapter, rows, slot.file, scene);
  const run = finished(handle);
  run.diagnostics.push(
    ...takeCodeWarnings(chapter.place.file, slot.file),
    ...scene.warnings,
    ...findings(rows, text, slot.number, slot.count, handle.screens()),
  );
  return run;
}

/** Draws chapter 0: the title card while the title is spoken. */
export function drawTitle(theme: Theme, drawing: Drawing): ChapterRun {
  const handle = engine.Chapter.render(drawing.metaJson, theme, 0, drawing.name, drawing.fps, drawing.lint, undefined);
  handle.titleCard();
  return finished(handle);
}
