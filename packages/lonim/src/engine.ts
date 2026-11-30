// The engine's API in Manim CE's form (class names kept, snake_case names in
// camelCase, Manim's defaults, keyword arguments in one last options object), over the jco
// bindings of the WebAssembly component (engine/generated, from crates/lonim-wasm/wit).
// Besides signatures and defaults it holds only what the design puts here: defineProject,
// defineChapter and the run functions, component/fail, the `.animate` builder and the
// callback table (host.ts). index.ts exports it: the Manim names on the namespace `m`
// (manim.ts), defineProject and defineChapter.
import { getCallSites } from "node:util";

import { engine } from "./generated/lonim.js";
import type {
  Animation as RawAnimation,
  Mobject as RawMobject,
  RateFunc,
  Chapter as RawChapter,
  Theme,
  Tracker as RawTracker,
  ArrowOptions,
} from "./generated/interfaces/lonim-engine-engine.js";
import type {
  Color,
  Diagnostic,
  Location,
  Point,
  ChapterText as RawChapterText,
  ParagraphText as RawParagraphText,
} from "./generated/interfaces/lonim-engine-types.js";
import { EngineError, call } from "./errors.ts";
import { register } from "./host.ts";
import { LatexError, texGlyphs } from "./tex.ts";

export type { Color, Diagnostic, Location, Point };
export { EngineError };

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

const RAW = Symbol("lonim.mobject");
const ANIMATION = Symbol("lonim.animation");

/** The engine handle of a Mobject (or of a component, through its Proxy). */
function raw(m: Mobject): RawMobject {
  return m[RAW];
}

function isPoint(v: unknown): v is Point {
  return Array.isArray(v) && v.length === 2 && typeof v[0] === "number" && typeof v[1] === "number";
}

/** A value as messages name it. */
export function describe(v: unknown): string {
  if (v === undefined) return "undefined";
  if (v === null) return "null";
  if (Array.isArray(v)) return `an array of ${String(v.length)}`;
  if (typeof v === "string") return `the string ${JSON.stringify(v.length > 40 ? `${v.slice(0, 40)}…` : v)}`;
  if (typeof v === "number" || typeof v === "boolean") return `the ${typeof v} ${String(v)}`;
  if (typeof v === "function") return `a function${v.name === "" ? "" : ` ${v.name}`}`;
  if (v instanceof Mobject) return "a Mobject";
  if (v instanceof Animation) return "an Animation";
  if (v instanceof Tracker) return "a ValueTracker";
  if (typeof v === "object") {
    const keys = Object.keys(v);
    return `an object { ${keys.slice(0, 6).join(", ")}${keys.length > 6 ? ", …" : ""} }`;
  }
  return typeof v;
}

/** An argument error (`E-JS-ARGUMENT`) with Manim's name of the function. */
function wrong(label: string, message: string, hint?: string): never {
  throw new EngineError({
    severity: "error",
    code: "E-JS-ARGUMENT",
    message: `${label}: ${message}`,
    stack: [],
    related: [],
    ...(hint === undefined ? {} : { hint }),
  });
}

function mobjectOf(label: string, v: unknown): RawMobject {
  if (v instanceof Mobject) return raw(v);
  return wrong(label, `expected a Mobject (a shape, text, VGroup or kit component); got ${describe(v)}`);
}

/** The Mobjects of rest arguments, arrays flattened. */
function mobjects(label: string, items: readonly unknown[]): RawMobject[] {
  return items.flat(Infinity).map((m: unknown) => mobjectOf(label, m));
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
    for (const m of mobjects("Mobject.add", items)) call(() => raw(this).add(m));
    return this;
  }
  remove(...items: Mobjects[]): this {
    for (const m of mobjects("Mobject.remove", items)) call(() => raw(this).remove(m));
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
    return call(() => raw(this).critical(direction));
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
  get height(): number {
    return raw(this).height();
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
    return call(() => raw(this).start());
  }
  /** The last point (an arrow: its tip). */
  getEnd(): Point {
    return call(() => raw(this).end());
  }
  isClosed(): boolean {
    return raw(this).isClosed();
  }
  getCubicBezierTuples(): [Point, Point, Point, Point][] {
    return raw(this).bezierTuples();
  }
  pointFromProportion(alpha: number): Point {
    return call(() => raw(this).pointFromProportion(alpha));
  }

  // placing
  /** Maps every point of the family through `f`. */
  applyFunction(f: (p: Point) => Point): this {
    const id = register((p: Point) => {
      const q: unknown = f(p);
      if (!isPoint(q))
        wrong("Mobject.applyFunction", `the function must return a point [x, y]; it returned ${describe(q)}`);
      return q;
    });
    call(() => raw(this).applyPoints(id));
    return this;
  }
  shift(vector: Point): this {
    call(() => raw(this).shift(vector));
    return this;
  }
  scale(scaleFactor: number, opts: { aboutPoint?: Point; aboutEdge?: Point } = {}): this {
    const o = opts;
    if (o.aboutPoint !== undefined) call(() => raw(this).scaleAbout(scaleFactor, o.aboutPoint ?? ORIGIN));
    else if (o.aboutEdge !== undefined) call(() => raw(this).scaleAboutEdge(scaleFactor, o.aboutEdge ?? ORIGIN));
    else call(() => raw(this).scale(scaleFactor));
    return this;
  }
  /** Stretches axis `dim` (0 x, 1 y) by `factor` about the critical point `aboutEdge`. */
  stretch(factor: number, dim: number, opts: { aboutEdge?: Point } = {}): this {
    call(() => raw(this).stretch(factor, dim, opts.aboutEdge ?? ORIGIN));
    return this;
  }
  stretchToFitHeight(height: number, opts: { aboutEdge?: Point } = {}): this {
    call(() => raw(this).stretchToFitHeight(height, opts.aboutEdge ?? ORIGIN));
    return this;
  }
  stretchToFitWidth(width: number, opts: { aboutEdge?: Point } = {}): this {
    call(() => raw(this).stretchToFitWidth(width, opts.aboutEdge ?? ORIGIN));
    return this;
  }
  scaleToFitWidth(width: number): this {
    call(() => raw(this).scaleToFitWidth(width));
    return this;
  }
  scaleToFitHeight(height: number): this {
    call(() => raw(this).scaleToFitHeight(height));
    return this;
  }
  /** Shrinks (never grows) to at most `width`. */
  fitWidth(width: number): this {
    call(() => raw(this).fitWidth(width));
    return this;
  }
  rotate(angle: number, opts: { aboutPoint?: Point } = {}): this {
    const about = opts.aboutPoint;
    if (about === undefined) call(() => raw(this).rotate(angle));
    else call(() => raw(this).rotateAbout(angle, about));
    return this;
  }
  moveTo(pointOrMobject: Point | Mobject, opts: { alignedEdge?: Point } = {}): this {
    const edge = opts.alignedEdge;
    if (pointOrMobject instanceof Mobject) {
      const target = pointOrMobject;
      if (edge === undefined) call(() => raw(this).moveToMobject(raw(target)));
      else call(() => raw(this).moveToAligned(target.getCriticalPoint(edge), edge));
    } else if (edge === undefined) call(() => raw(this).moveTo(pointOrMobject));
    else call(() => raw(this).moveToAligned(pointOrMobject, edge));
    return this;
  }
  nextTo(mobjectOrPoint: Mobject | Point, direction: Point = RIGHT, opts: { buff?: number } = {}): this {
    const buff = opts.buff ?? MED_SMALL_BUFF;
    if (mobjectOrPoint instanceof Mobject) {
      const other = mobjectOrPoint;
      call(() => raw(this).nextTo(raw(other), direction, buff));
    } else call(() => raw(this).nextToPoint(mobjectOrPoint, direction, buff));
    return this;
  }
  toCorner(corner: Point = DL, opts: { buff?: number } = {}): this {
    call(() => raw(this).toCorner(corner, opts.buff ?? MED_LARGE_BUFF));
    return this;
  }
  toEdge(edge: Point = LEFT, opts: { buff?: number } = {}): this {
    call(() => raw(this).toEdge(edge, opts.buff ?? MED_LARGE_BUFF));
    return this;
  }
  alignTo(mobject: Mobject, direction: Point): this {
    call(() => raw(this).alignTo(raw(mobject), direction));
    return this;
  }
  replace(mobject: Mobject, opts: { dimToMatch?: number; stretch?: boolean } = {}): this {
    call(() => raw(this).replace(raw(mobject), opts.dimToMatch ?? 0, opts.stretch ?? false));
    return this;
  }
  /** Rotates and scales the own straight path so it runs from `start` to `end`. */
  putStartAndEndOn(start: Point, end: Point): this {
    call(() => raw(this).putStartAndEndOn(start, end));
    return this;
  }
  arrange(direction: Point = RIGHT, opts: { buff?: number } = {}): this {
    call(() => raw(this).arrange(direction, opts.buff ?? MED_SMALL_BUFF));
    return this;
  }
  arrangeInGrid(rows: number, cols: number, opts: { buff?: number } = {}): this {
    call(() => raw(this).arrangeInGrid(rows, cols, opts.buff ?? MED_SMALL_BUFF));
    return this;
  }

  // style
  /** `setFill(color, { opacity })`; `setFill({ opacity })` keeps the colour. */
  setFill(color?: Color | { opacity?: number }, opts: { opacity?: number } = {}): this {
    const c = typeof color === "string" ? color : undefined;
    const o = typeof color === "object" ? color : opts;
    call(() => raw(this).setFill(c, o.opacity));
    return this;
  }
  /** `setStroke(color, { width, opacity })`; `setStroke({ width })` keeps the colour. */
  setStroke(
    color?: Color | { width?: number; opacity?: number },
    opts: { width?: number; opacity?: number } = {},
  ): this {
    const c = typeof color === "string" ? color : undefined;
    const o = typeof color === "object" ? color : opts;
    call(() => raw(this).setStroke(c, o.width, o.opacity));
    return this;
  }
  setColor(color: Color): this {
    call(() => raw(this).setColor(color));
    return this;
  }
  setOpacity(opacity: number): this {
    call(() => raw(this).setOpacity(opacity));
    return this;
  }
  /** Multiplies both opacities by `1 - darkness`. */
  fade(darkness = 0.5): this {
    call(() => raw(this).fade(darkness));
    return this;
  }
  getFillOpacity(): number {
    return raw(this).fillOpacity();
  }
  /** The fill opacity as drawn (the parents' opacity included). */
  getDrawnFillOpacity(): number {
    return raw(this).drawnFillOpacity();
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
    call(() => raw(this).becomePointsOf(raw(other)));
    return this;
  }
  /** Becomes a copy of `other`: points, styles, children, kind and flags. */
  become(other: Mobject): this {
    call(() => raw(this).becomeCopyOf(raw(other)));
    return this;
  }
  /** Takes the own path (points only) of `other`. */
  takePath(other: Mobject): this {
    raw(this).takePath(raw(other));
    return this;
  }

  // kinds and lint marks
  /** "group" | "shape" | "text" | "arrow". */
  kind(): string {
    return raw(this).kind();
  }
  isText(): boolean {
    return raw(this).isText();
  }
  isArrow(): boolean {
    return raw(this).isArrow();
  }
  /** The text without whitespace ("" for a non-text). */
  text(): string {
    return raw(this).text();
  }
  get fontSize(): number {
    return raw(this).fontSize();
  }
  /** The class name used in lint messages ("Rectangle", "VGroup", ...). */
  className(): string {
    return raw(this).className();
  }
  named(name: string): this {
    raw(this).named(name);
    return this;
  }
  /** Structural text (titles, notes): skipped by the label rules. */
  markExempt(): this {
    raw(this).markExempt();
    return this;
  }
  /** Intentionally translucent: skipped by the ghost and duplicate checks. */
  markDimOk(): this {
    raw(this).markDimOk();
    return this;
  }
  /** A box that arrows must not cross and labels must not straddle. */
  markNode(on = true): this {
    raw(this).markNode(on);
    return this;
  }
  /** A strike line that crosses its words on purpose. */
  markStrike(): this {
    raw(this).markStrike();
    return this;
  }

  // updaters
  /** Runs `f(m, dt)` on every frame while on stage; with `callUpdater`, once now with dt 0. */
  addUpdater(f: (m: this, dt: number) => void, opts: { callUpdater?: boolean } = {}): this {
    const id = register((dt: number) => {
      f(this, dt);
    });
    call(() => raw(this).addUpdater(id, opts.callUpdater ?? false));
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
    call(() => raw(this).update(dt));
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

  // component hooks
  /** A rule on the picture: lint calls `f()` at each held still frame; a string is a problem
   * a viewer would see (W-LINT-COMPONENT), null or undefined is fine. */
  setCheck(f: () => string | null | undefined): this {
    const id = register(() => {
      const r: unknown = f();
      if (r === null || r === undefined || typeof r === "string") return r;
      return `its setCheck function returned ${describe(r)}, not a string or null`;
    });
    raw(this).setCheck(id);
    return this;
  }
  /** Called by `refit` after a recap scaled the group by `scale` about `oldCenter` and moved
   * it to `newCenter`, so a component keeps its own geometry in step. */
  setRefit(f: (scale: number, oldCenter: Point, newCenter: Point) => void): this {
    raw(this).setRefit(register(f));
    return this;
  }
  /** Calls the refit function of this node, if it has one. */
  refit(scale: number, oldCenter: Point, newCenter: Point): this {
    call(() => raw(this).refit(scale, oldCenter, newCenter));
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
}

/** One animation: it plays once. */
export class Animation {
  readonly [ANIMATION]: RawAnimation;

  constructor(handle: RawAnimation) {
    this[ANIMATION] = handle;
  }

  /** Manim `set_rate_func`. */
  setRateFunc(rateFunc: RateFunc): this {
    call(() => this[ANIMATION].setRateFunc(rateFunc));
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

function animationOf(label: string, v: unknown, at: string): RawAnimation {
  if (v instanceof Animation) {
    if (v[ANIMATION].used()) {
      throw new EngineError({
        severity: "error",
        code: "E-JS-ANIM-USED",
        message: `${label}: ${at} was already played or put in another animation`,
        hint: "an Animation plays once: make a new one for each play",
        stack: [],
        related: [],
      });
    }
    return v[ANIMATION];
  }
  const hint =
    v === undefined
      ? "an undefined value: did the function that makes it forget to return it?"
      : v instanceof Mobject
        ? "a Mobject is not an animation: wrap it, for example m.FadeIn(mob) or m.Create(mob), or use s.add(mob)"
        : "pass animations made by m.FadeIn, m.Create, mob.animate, a component's to(), …";
  return wrong(label, `${at} must be an Animation or an array of them; got ${describe(v)}`, hint);
}

function isOptions(v: unknown): v is Record<string, unknown> {
  return (
    typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof Mobject) && !(v instanceof Animation)
  );
}

/** Rest arguments with an optional options object last. */
function split<O>(args: readonly unknown[]): [unknown[], O | undefined] {
  const last = args.at(-1);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the options object is the caller's declared type O
  return isOptions(last) ? [args.slice(0, -1), last as O] : [[...args], undefined];
}

/** The animations of rest arguments (arrays flatten), each checked. */
function animations(label: string, items: readonly unknown[]): RawAnimation[] {
  const out: RawAnimation[] = [];
  const walk = (v: unknown, at: string): void => {
    if (Array.isArray(v))
      v.forEach((x: unknown, i) => {
        walk(x, `${at}[${String(i)}]`);
      });
    else out.push(animationOf(label, v, at));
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
  if (o.shift !== undefined) {
    const v = o.shift;
    call(() => h.setShift(v));
  }
  if (o.scale !== undefined) {
    const k = o.scale;
    call(() => h.setScale(k));
  }
  if (o.pathArc !== undefined) {
    const angle = o.pathArc;
    call(() => h.setPathArc(angle));
  }
  if (o.rateFunc !== undefined) {
    const r = o.rateFunc;
    call(() => h.setRateFunc(r));
  }
  if (o.lagRatio !== undefined) {
    const x = o.lagRatio;
    call(() => h.setLagRatio(x));
  }
  if (o.remover === true) call(() => h.setRemover());
  if (label === "") return a;
  return a;
}

function anim(
  label: string,
  make: () => RawAnimation,
  o: AnimationOptions & { pathArc?: number; shift?: Point; scale?: number } = {},
): Animation {
  return withOptions(new Animation(call(make)), label, o);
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
export function FadeIn(mobject: Mobject, opts: AnimationOptions & { shift?: Point; scale?: number } = {}): Animation {
  return anim("FadeIn", () => engine.fadeIn(raw(mobject)), opts);
}
export function FadeOut(
  mobject: Mobject,
  opts: AnimationOptions & { shift?: Point; scale?: number; targetPosition?: Point } = {},
): Animation {
  const { targetPosition, ...rest } = opts;
  if (targetPosition !== undefined) return anim("FadeOut", () => engine.fadeOutTo(raw(mobject), targetPosition), rest);
  return anim("FadeOut", () => engine.fadeOut(raw(mobject)), rest);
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
export function Write(mobject: Mobject, opts: AnimationOptions = {}): Animation {
  return anim("Write", () => engine.write(raw(mobject)), opts);
}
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
export function Indicate(mobject: Mobject, opts: AnimationOptions = {}): Animation {
  return anim("Indicate", () => engine.indicate(raw(mobject)), opts);
}
export function Circumscribe(
  mobject: Mobject,
  opts: AnimationOptions & { color?: Color; buff?: number } = {},
): Animation {
  const { color = YELLOW, buff = SMALL_BUFF, ...rest } = opts;
  return anim("Circumscribe", () => engine.circumscribe(raw(mobject), color, buff), rest);
}
export function Flash(
  point: Point,
  opts: AnimationOptions & { color?: Color; numLines?: number; flashRadius?: number; lineLength?: number } = {},
): Animation {
  const { color = YELLOW, numLines = 12, flashRadius = 0.3, lineLength = 0.2, ...rest } = opts;
  return anim("Flash", () => engine.flash(point, color, numLines, flashRadius, lineLength), rest);
}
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
  for (const [param, v] of [
    ["mobject", mobject],
    ["target", target],
  ] as const) {
    if (!(v instanceof MathTexMobject))
      wrong("TransformMatchingTex", `${param} must be a MathTex or a Tex; got ${describe(v)}`);
  }
  return anim(
    "TransformMatchingTex",
    () => engine.transformMatching(raw(mobject), raw(target), [...mobject.texStrings], [...target.texStrings]),
    opts,
  );
}
/** Plays animations as one. */
export function AnimationGroup(...args: (Animations | AnimationOptions)[]): Animation {
  const [items, o] = split<AnimationOptions>(args);
  return anim("AnimationGroup", () => engine.animationGroup(animations("AnimationGroup", items)), o);
}
export function LaggedStart(...args: (Animations | AnimationOptions)[]): Animation {
  const [items, o = {}] = split<AnimationOptions>(args);
  const { lagRatio = 0.05, ...rest } = o;
  return anim("LaggedStart", () => engine.laggedStart(animations("LaggedStart", items), lagRatio), rest);
}
export function Succession(...args: (Animations | AnimationOptions)[]): Animation {
  const [items, o] = split<AnimationOptions>(args);
  return anim("Succession", () => engine.succession(animations("Succession", items)), o);
}
/** Plays the animations to their end at once, off stage (not in Manim). */
export function settle(...items: Animations[]): void {
  call(() => {
    engine.settle(animations("settle", items));
  });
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
    call(() => {
      this.#raw.setValue(value);
    });
    return this;
  }
  incrementValue(delta: number): this {
    return this.setValue(this.getValue() + delta);
  }
  /** `tracker.animate.setValue(v)` or `tracker.animate.incrementValue(d)`. */
  get animate(): { setValue(value: number): Animation; incrementValue(delta: number): Animation } {
    const t = this.#raw;
    return {
      setValue: (value) => new Animation(call(() => t.animateTo(value))),
      incrementValue: (delta) => new Animation(call(() => t.animateBy(delta))),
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

function shape(make: () => RawMobject): Mobject {
  return new Mobject(call(make));
}

/** House-font text. All on-screen words use Text. */
export function Text(
  text: string,
  opts: { fontSize?: number; color?: Color; weight?: typeof BOLD | typeof NORMAL } = {},
): Mobject {
  const { fontSize = 48, color = WHITE, weight = NORMAL } = opts;
  return shape(() => engine.text(text, fontSize, color, weight === BOLD));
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
    if (i < 0) wrong(`${this.className()}.indexOfPart`, "the Mobject is not a part of this formula");
    return i;
  }
  indexOfPartByTex(tex: string, opts: TexMatch = {}): number {
    const part = this.getPartByTex(tex, opts);
    if (part === undefined) {
      return wrong(
        `${this.className()}.indexOfPartByTex`,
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

function formula(name: "MathTex" | "Tex", strings: readonly unknown[], opts: TexOptions): MathTexMobject {
  const text = name === "Tex";
  const {
    fontSize = 48,
    color = WHITE,
    argSeparator = text ? "" : " ",
    substringsToIsolate = [],
    texToColorMap = {},
  } = opts;
  strings.forEach((s, i) => {
    if (typeof s !== "string") wrong(name, `argument ${String(i)} must be a LaTeX string; got ${describe(s)}`);
  });
  if (!Number.isFinite(fontSize)) wrong(name, `fontSize must be a finite number; got ${describe(fontSize)}`);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- each argument was checked to be a string
  const texStrings = texParts(strings as string[], [...substringsToIsolate, ...Object.keys(texToColorMap)]);
  let glyphs;
  try {
    glyphs = texGlyphs(texStrings, argSeparator, text, fontSize);
  } catch (e) {
    if (!(e instanceof LatexError)) throw e;
    throw new EngineError({
      severity: "error",
      code: "E-JS-LATEX",
      message: `${name}: ${e.message}`,
      hint: "each argument and each {{ }} group must be LaTeX that parses alone (MathJax with the TeX packages of docs/api.md); colour parts with setColorByTex",
      stack: [],
      related: [],
    });
  }
  const handle = call(() => engine.tex(name, glyphs, color));
  const f = new MathTexMobject(handle, texStrings, texStrings.join(argSeparator));
  return f.setColorByTexToColorMap(texToColorMap);
}

function texArguments(args: readonly unknown[]): [unknown[], TexOptions] {
  const [strings, o] = split<TexOptions>(args);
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
  return new Mobject(engine.vGroup(mobjects("VGroup", items)));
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

export function Polygon(...vertices: Points[]): Mobject {
  return shape(() => engine.polygon(points(vertices)));
}
/** An open polyline through `points` (not in Manim). */
export function Polyline(...items: Points[]): Mobject {
  return shape(() => engine.polyline(points(items)));
}
export function Rectangle(opts: { width?: number; height?: number } = {}): Mobject {
  return shape(() => engine.rectangle(opts.width ?? 4, opts.height ?? 2));
}
export function RoundedRectangle(opts: { width?: number; height?: number; cornerRadius?: number } = {}): Mobject {
  return shape(() => engine.roundedRectangle(opts.width ?? 4, opts.height ?? 2, opts.cornerRadius ?? 0.5));
}
export function Square(opts: { sideLength?: number } = {}): Mobject {
  return shape(() => engine.square(opts.sideLength ?? 2));
}
export function Arc(opts: { radius?: number; startAngle?: number; angle?: number } = {}): Mobject {
  return shape(() => engine.arc(opts.radius ?? 1, opts.startAngle ?? 0, opts.angle ?? TAU / 4));
}
export function Circle(opts: { radius?: number } = {}): Mobject {
  return shape(() => engine.circle(opts.radius ?? 1));
}
export function Dot(point: Point = ORIGIN, opts: { radius?: number; color?: Color } = {}): Mobject {
  return shape(() => engine.dot(point, opts.radius ?? 0.08, opts.color ?? WHITE));
}
export function Ellipse(opts: { width?: number; height?: number } = {}): Mobject {
  return shape(() => engine.ellipse(opts.width ?? 2, opts.height ?? 1));
}
export function AnnularSector(
  opts: { innerRadius?: number; outerRadius?: number; angle?: number; startAngle?: number } = {},
): Mobject {
  return shape(() =>
    engine.annularSector(opts.innerRadius ?? 1, opts.outerRadius ?? 2, opts.angle ?? TAU / 4, opts.startAngle ?? 0),
  );
}
export function RegularPolygon(n = 6): Mobject {
  return shape(() => engine.regularPolygon(n));
}
export function Triangle(): Mobject {
  return new Mobject(engine.triangle());
}
export function Star(n = 5, opts: { outerRadius?: number } = {}): Mobject {
  return shape(() => engine.star(n, opts.outerRadius ?? 1));
}
export function Line(start: Point = LEFT, end: Point = RIGHT): Mobject {
  return shape(() => engine.line(start, end));
}
/** A smooth curve through `points` (not in Manim). */
export function SmoothCurve(...items: Points[]): Mobject {
  return shape(() => engine.smoothCurve(points(items)));
}
export function CubicBezier(startAnchor: Point, startHandle: Point, endHandle: Point, endAnchor: Point): Mobject {
  return shape(() => engine.cubicBezier(startAnchor, startHandle, endHandle, endAnchor));
}
/** A cubic from `start` to `end` that passes through `points` (not in Manim). */
export function CurveThrough(start: Point, handle1: Point, handle2: Point, end: Point, through: Point[]): Mobject {
  return shape(() => engine.curveThrough(start, handle1, handle2, end, through));
}
export function DashedVMobject(mobject: Mobject, opts: { numDashes?: number } = {}): Mobject {
  return new Mobject(engine.dashed(raw(mobject), opts.numDashes ?? 15));
}
/** Manim's `DashedLine`; `numDashes` sets the count directly (not in Manim). */
export function DashedLine(
  start: Point = LEFT,
  end: Point = RIGHT,
  opts: { dashLength?: number; numDashes?: number } = {},
): Mobject {
  const n = opts.numDashes ?? Math.max(2, Math.ceil((norm(sub(end, start)) / (opts.dashLength ?? 0.05)) * 0.5));
  return shape(() => engine.dashedLine(start, end, n));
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
/** A line with a flat triangular tip (not in Manim). */
export function TippedLine(
  start: Point,
  end: Point,
  color: Color,
  width: number,
  tip: number,
  tipWidth: number,
): Mobject {
  return shape(() => engine.tippedLine(start, end, color, width, tip, tipWidth));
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
    engine.redrawn(mobjectOf("alwaysRedraw", make()));
  });
  return shape(() => engine.alwaysRedraw(id));
}

// --- kit helpers -----------------------------------------------------------------------

/** An error with `code` and an optional hint (kit and component errors). */
export class KitError extends Error {
  readonly code: string;
  readonly hint: string | undefined;

  constructor(code: string, message: string, hint?: string) {
    super(message);
    this.name = "KitError";
    this.code = code;
    this.hint = hint;
  }
}

/** The allowed name nearest to `got`, if it is close enough to be a misspelling. */
export function near(got: string, allowed: readonly string[]): string | undefined {
  return engine.near(got, [...allowed]);
}

/** Throws a diagnostic with `code` (E-KIT-...). With `got` and `allowed`, the hint names the
 * near match ("did you mean ...") or lists the allowed values. */
export function fail(code: string, message: string, choices?: { got: string; allowed: readonly string[] }): never {
  if (!/^E-[A-Z0-9-]+$/.test(code)) {
    throw new KitError("E-KIT-FAIL", `fail: the code must look like "E-KIT-SOMETHING"; got ${describe(code)}`);
  }
  let hint: string | undefined;
  if (choices !== undefined) {
    const n = near(choices.got, choices.allowed);
    hint = n === undefined ? `use one of: ${choices.allowed.join(", ")}` : `did you mean "${n}"?`;
  }
  throw new KitError(code, message, hint);
}

// Names that the runtime itself probes (string conversion, JSON, promises, inspection).
const PROBED = new Set(["then", "toJSON", "inspect", "constructor"]);

/** A component: `methods` first, then the Mobject methods of `mobject` (its group), which is
 * also what `s.add(component)` and every Mobject argument receive. Reading a property in
 * neither is an error (E-KIT-UNKNOWN-NAME) with the near names. */
export function component<T extends object>(name: string, mobject: Mobject, methods: T): T & Mobject {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the Proxy forwards every Mobject member to `mobject`
  return new Proxy(methods, {
    get(t, key) {
      if (typeof key === "symbol") return Reflect.get(mobject, key);
      if (key in t) return Reflect.get(t, key);
      if (key in mobject) {
        const v: unknown = Reflect.get(mobject, key);
        if (typeof v !== "function" || v instanceof Animation) return v;
        return (...args: unknown[]): unknown => Reflect.apply(v, mobject, args);
      }
      if (PROBED.has(key)) return undefined;
      const own = Object.keys(t);
      const inherited = Object.getOwnPropertyNames(Mobject.prototype)
        .filter((n) => n !== "constructor")
        .toSorted();
      const all = [...own, ...inherited];
      const n = near(key, all);
      throw new KitError(
        "E-KIT-UNKNOWN-NAME",
        `${name} has no "${key}"`,
        n === undefined ? `${name} has: ${all.join(", ")}` : `did you mean ${n}?`,
      );
    },
    has(t, key) {
      return key in t || key in mobject;
    },
    getPrototypeOf() {
      return Mobject.prototype;
    },
  }) as T & Mobject;
}

// --- chapters --------------------------------------------------------------------------

const CHAPTER = Symbol("lonim.chapter");
const ROW = Symbol("lonim.row");

/** A paragraph of the chapter's text, for a kit check: its place, its says and moves, and
 * its index in the chapter (from 0). */
export interface CheckedParagraph extends RawParagraphText {
  index: number;
}

/** The chapter's text, for a kit check, with the chapter's number (from 1) and the number of
 * chapters of the video. */
export interface CheckedChapter extends RawChapterText {
  number: number;
  count: number;
}

/** One kit finding: a warning that `lonim check` and `lonim lint` print. */
export interface Finding {
  code: `W-KIT-${string}`;
  message: string;
  /** The default is the line of the paragraph. */
  at?: Location;
}

/** A kit's rules on one paragraph: lonim calls it one time, when the rows are complete. */
export type Check = (p: CheckedParagraph, chapter: CheckedChapter) => Finding[];

/** A call site: the file (a path), line and column. */
type Site = Location;

type RowData =
  | { readonly kind: "paragraph"; readonly sites: readonly Site[]; readonly check: Check | undefined }
  | { readonly kind: "say"; readonly sites: readonly Site[]; readonly text: string }
  | {
      readonly kind: "show";
      readonly sites: readonly Site[];
      readonly note: string;
      readonly move: ((s: Scene) => void) | undefined;
    };

/** One row of a chapter: `paragraph(…)`, `say(text)` or `show(note, move)`. */
export interface Row {
  readonly [ROW]: RowData;
}

/** The fields of `defineChapter`: one chapter of a video. */
export interface ChapterFields {
  /** The `##` heading, spoken first. */
  heading: string;
  /** The one recurring picture that the chapter is built on. */
  metaphor: string;
  /** Makes the objects of the chapter and returns its rows in time order. lonim calls it for
   * each run, and it must return the same rows each time. */
  rows: () => Row[];
}

/** What `defineChapter` returns. */
export interface ChapterDefinition extends Readonly<ChapterFields> {
  readonly [CHAPTER]: true;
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

function chapterError(message: string, hint: string): never {
  throw new KitError("E-CHAPTER-DEFINE", message, hint);
}

function projectError(message: string, hint: string): never {
  throw new KitError("E-PROJECT-DEFINE", message, hint);
}

/** `export default defineChapter({ heading, metaphor, rows: () => [ … ] })`: one chapter.
 * Makes no engine call. */
export function defineChapter(fields: ChapterFields): ChapterDefinition {
  const place = definePlace();
  const { heading, metaphor, rows } = fields;
  if (typeof heading !== "string") chapterError("defineChapter: heading must be a text", "give the chapter heading");
  if (typeof metaphor !== "string") chapterError("defineChapter: metaphor must be a text", "give the chapter metaphor");
  if (typeof rows !== "function") {
    chapterError(
      `defineChapter: rows must be a function; got ${describe(rows)}`,
      "return the rows from rows: () => [paragraph(), say(…), show(…)]",
    );
  }
  return { [CHAPTER]: true, heading, metaphor, rows, place };
}

/** True for a value that defineChapter made. */
export function isChapterDefinition(v: unknown): v is ChapterDefinition {
  return typeof v === "object" && v !== null && CHAPTER in v;
}

const PROJECT = Symbol("lonim.project");

/** The fields of `defineProject`: one video. */
export interface ProjectFields {
  /** The video title: the title card (chapter 0) and, as a slug, the project's name. */
  title: string;
  /** The source article: it sets the topic and scope. */
  article: string;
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

/** `export default defineProject({ title, article, storyboard, chapters })`: one
 * video. Makes no engine call. */
export function defineProject(fields: ProjectFields): ProjectDefinition {
  const place = definePlace();
  const { title, article, storyboard = "", chapters } = fields;
  if (typeof title !== "string" || title.trim() === "")
    projectError("defineProject: title must be a text", "give the video title");
  if (typeof article !== "string") projectError("defineProject: article must be a text", "name the source article");
  if (typeof storyboard !== "string")
    projectError("defineProject: storyboard must be a text", "write the storyboard header as a text");
  if (!Array.isArray(chapters) || chapters.length === 0) {
    projectError(
      "defineProject: chapters must be a list of at least one chapter",
      "import each chapter module and list them in order",
    );
  }
  chapters.forEach((s, i) => {
    if (!isChapterDefinition(s)) {
      projectError(
        `defineProject: chapter ${String(i + 1)} is ${describe(s)}, not a chapter made by defineChapter`,
        "import the default export of the chapter module",
      );
    }
  });
  return { [PROJECT]: true, title, article, storyboard, chapters, place };
}

/** True for a value that defineProject made. */
export function isProjectDefinition(v: unknown): v is ProjectDefinition {
  return typeof v === "object" && v !== null && PROJECT in v;
}

/** True while a move runs: a row made then is an error. */
let moving = false;

function row(name: string, data: (sites: Site[]) => RowData): Row {
  if (moving) {
    throw new KitError(
      "E-CHAPTER-ROW-IN-MOVE",
      `${name}: called while a move runs`,
      "rows are the items of the list that rows returns; a move only changes the picture",
    );
  }
  return { [ROW]: data(sites()) };
}

/** Starts a paragraph: one narration cue. `check` is for kits: lonim calls it one time, when
 * the rows are complete, and reports its findings. */
export function paragraph(check?: Check): Row {
  return row("paragraph", (s) => ({ kind: "paragraph", sites: s, check }));
}

/** The next words of the narration. */
export function say(text: string): Row {
  return row("say", (s) => ({ kind: "say", sites: s, text }));
}

/** A move: `note` says what changes on screen, and `move` changes it, on the first word of the
 * `say` above it. With no `move`, an open move: no animation yet. `() => {}` is a hold. */
export function show(note: string, move?: (s: Scene) => void): Row {
  return row("show", (s) => ({ kind: "show", sites: s, note, move }));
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

  /** Plays animations together (Manim `self.play`); `runTime` default 1 s. */
  play(...args: (Animations | { runTime?: number })[]): void {
    const at = this.#place();
    const [items, o] = split<{ runTime?: number }>(args);
    const runTime = o?.runTime ?? 1;
    const list = animations("s.play", items);
    call(() => {
      this.#raw.play(at, list, runTime);
    });
  }
  add(...items: Mobjects[]): void {
    for (const r of mobjects("s.add", items)) {
      call(() => {
        this.#raw.add(r);
      });
    }
  }
  remove(...items: Mobjects[]): void {
    for (const r of mobjects("s.remove", items)) {
      call(() => {
        this.#raw.remove(r);
      });
    }
  }
  /** Holds the picture for `duration` seconds (Manim `self.wait`). */
  wait(duration = 1): void {
    const at = this.#place();
    call(() => {
      this.#raw.wait(at, duration);
    });
  }
  /** Fades everything except the docked heading and `keep` (a new canvas). */
  fadeAll(opts: { keep?: Mobjects } = {}): void {
    const at = this.#place();
    const keep = mobjects("s.fadeAll", [opts.keep ?? []]);
    call(() => {
      this.#raw.fadeAll(at, keep);
    });
  }
  /** Everything on screen except the docked heading, as one group. */
  canvas(): Mobject {
    return new Mobject(call(() => this.#raw.canvas()));
  }
  /** A kit finding on the picture: the warning `code` with `message`, at the calling line or at
   * `at`. `lonim lint` reports it. */
  warn(code: `W-KIT-${string}`, message: string, at?: Location): void {
    const location = at ?? this.#place();
    this.#warnings.push({ severity: "warning", code, message, location, stack: [], related: [] });
  }
  /** The kit findings so far. */
  get warnings(): readonly Diagnostic[] {
    return this.#warnings;
  }
  /** Seconds since the chapter start. */
  get time(): number {
    return call(() => this.#raw.time());
  }
}

/** The place in chapter file `file` of a row or a call: the first of `sites` in it. */
function placeIn(all: readonly Site[], file: string, name: string): Location {
  const site = all.find((s) => s.file === file);
  return site === undefined ? { file: name, line: 0, col: 0 } : { ...site, file: name };
}

/** How lonim reads a chapter. */
export interface ReadOptions {
  theme: Theme;
  /** The chapter's number, from 1 (default 1). */
  chapter?: number | undefined;
  /** The number of chapters of the video (default 1). */
  chapters?: number | undefined;
  /** The chapter file as diagnostics name it (default: its path). */
  file?: string | undefined;
}

/** What `readChapter` gives: the chapter's text, and its problems that did not stop it (text
 * rules and kit findings). */
export interface ChapterRead {
  text: RawChapterText;
  diagnostics: Diagnostic[];
}

/** The rows of a chapter: a new call of its `rows`. */
function rowsOf(chapter: ChapterDefinition): RowData[] {
  const list: unknown = chapter.rows();
  if (!Array.isArray(list)) {
    chapterError(
      `rows must return a list of rows; got ${describe(list)}`,
      "return [paragraph(), say(…), show(…)] from rows",
    );
  }
  return list.map((item: unknown, i) => {
    if (typeof item !== "object" || item === null || !(ROW in item)) {
      chapterError(
        `rows: item ${String(i)} is ${describe(item)}, not a row`,
        "list only paragraph(…), say(…) and show(…) calls",
      );
    }
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only row() makes an object with ROW
    return (item as Row)[ROW];
  });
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
  call(() => {
    handle.header({ ...chapter.place, file: name }, chapter.heading, chapter.metaphor);
  });
  for (const r of rows) {
    const at = placeIn(r.sites, file, name);
    if (r.kind === "paragraph") {
      call(() => {
        handle.paragraph(at);
      });
    } else if (r.kind === "say") {
      call(() => {
        handle.say(at, r.text);
      });
    } else if (r.move === undefined) {
      call(() => {
        handle.todo(at, r.note);
      });
    } else {
      call(() => {
        handle.show(at, r.note);
      });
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

/** The findings of the paragraph checks on the complete text. */
function findings(rows: readonly RowData[], text: RawChapterText, number: number, count: number): Diagnostic[] {
  const chapter: CheckedChapter = { ...text, number, count };
  const out: Diagnostic[] = [];
  let index = -1;
  for (const r of rows) {
    if (r.kind !== "paragraph") continue;
    index += 1;
    const p = text.paragraphs[index];
    if (r.check === undefined || p === undefined) continue;
    for (const f of r.check({ ...p, index }, chapter)) {
      const location = f.at ?? p.place;
      out.push({
        severity: "warning",
        code: f.code,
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
  options: ReadOptions,
): { text: RawChapterText; problems: Diagnostic[] } {
  const handle = call(() => engine.Chapter.textPass(options.chapter ?? 1, (options.chapters ?? 1) + 1, options.theme));
  write(handle, chapter, rows, options.file ?? chapter.place.file);
  call(() => {
    handle.finish();
  });
  return { text: handle.text(), problems: handle.problems() };
}

/** Reads a chapter: calls `rows` and no move. A chapter error is thrown (an EngineError, a
 * KitError or the JS error). */
export function readChapter(chapter: ChapterDefinition, options: ReadOptions): ChapterRead {
  const rows = rowsOf(chapter);
  const { text, problems } = textOf(chapter, rows, options);
  return {
    text,
    diagnostics: [...problems, ...findings(rows, text, options.chapter ?? 1, options.chapters ?? 1)],
  };
}

/** How lonim draws a chapter against a narration. */
export interface RenderOptions extends ReadOptions {
  /** The narration meta (JSON text). */
  metaJson: string;
  /** Frames per second (default 15, the Lottie rate). */
  fps?: number | undefined;
  /** Run every check and draw no frames. */
  lint?: boolean | undefined;
  /** `"a-b"`: draw only local cues a to b. */
  cues?: string | undefined;
  /** The name of the Lottie animation (default: the heading). */
  name?: string | undefined;
}

/** A drawn chapter: its text, its problems and lint findings, and its Lottie. */
export interface ChapterRun {
  text: RawChapterText;
  /** Text problems that did not stop the chapter, kit findings and lint findings. */
  diagnostics: Diagnostic[];
  lottie: string;
  frames: number;
  windowStart: number | undefined;
  chapterSeconds: number;
}

function finished(handle: RawChapter): ChapterRun {
  call(() => {
    handle.finish();
  });
  return {
    text: handle.text(),
    diagnostics: [...handle.problems(), ...handle.report()],
    lottie: handle.lottie(),
    frames: handle.frames(),
    windowStart: handle.windowStart(),
    chapterSeconds: handle.chapterSeconds(),
  };
}

/** Draws a chapter on the narration clock: calls `rows`, then each move in list order, on the
 * first word of its `say`. An open move holds the picture. A chapter error is thrown (an
 * EngineError, a KitError or the JS error). */
export function renderChapter(chapter: ChapterDefinition, options: RenderOptions): ChapterRun {
  const rows = rowsOf(chapter);
  const { text } = textOf(chapter, rows, options);
  const number = options.chapter ?? 1;
  const name = options.file ?? chapter.place.file;
  const handle = call(() =>
    engine.Chapter.render(
      options.metaJson,
      options.theme,
      number,
      options.name ?? chapter.heading,
      options.fps ?? 15,
      options.lint ?? false,
      options.cues,
      text,
    ),
  );
  const scene = new Scene(handle, chapter.place.file, name);
  write(handle, chapter, rows, name, scene);
  const run = finished(handle);
  run.diagnostics.push(...scene.warnings, ...findings(rows, text, number, options.chapters ?? 1));
  return run;
}

/** How lonim draws chapter 0, the title card. */
export interface TitleOptions {
  theme: Theme;
  metaJson: string;
  name: string;
  fps?: number | undefined;
  lint?: boolean | undefined;
}

/** Draws chapter 0: the title card while the title is spoken. */
export function renderTitle(options: TitleOptions): ChapterRun {
  const handle = call(() =>
    engine.Chapter.render(
      options.metaJson,
      options.theme,
      0,
      options.name,
      options.fps ?? 15,
      options.lint ?? false,
      undefined,
      undefined,
    ),
  );
  call(() => {
    handle.titleCard();
  });
  return finished(handle);
}
