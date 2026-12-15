// The engine's API in Manim CE's form (class names kept, snake_case names in
// camelCase, Manim's defaults, keyword arguments in one last options object), over the jco
// bindings of the WebAssembly component (engine/generated, from crates/aula-engine/wit).
// Besides signatures and defaults it holds only what the design puts here: AulaVideo,
// AulaChapter and the run functions, the `.animate` builder and the
// callback table (host.ts). index.ts exports it: the Manim names on the namespace `m`
// (manim.ts), AulaVideo and AulaChapter.

import {
  engine,
  AulaError,
  fault,
  type Asset,
  type AssetUse,
  isAsset,
  isDiagnostic,
  notAsset,
  ownModule,
  type ResolvedAsset,
  READING_FORM,
  type Reading,
  rawReading,
  readingProblem,
  probeMedia,
  probePicture,
  register,
  texGlyphs,
  type Animation as RawAnimation,
  type Mobject as RawMobject,
  type Rate as RawRate,
  type RateName,
  type Chapter as RawChapter,
  type Narration,
  type NarrationWait,
  type Pace,
  type Tracker as RawTracker,
  type NumberSettings,
  type CapStyle as RawCapStyle,
  type JointType as RawJointType,
  type LexiconEntry,
  type SayPart,
  type ClipFile,
  type PlayedEmbed,
  type Result,
  type TextRole,
  type TextSlant,
  type FaceStyle,
  type Color,
  type Diagnostic,
  type Location,
  type Point,
  type ChapterText as RawChapterText,
  type StackFrame,
} from "aula-engine";
import type { Theme } from "./theme.ts";
import { type ChapterFacts, type Notes, OrderRules, type ParagraphFacts, timedFindings } from "./rules.ts";
import {
  angleOfVector,
  getSmoothCubicBezierHandlePoints,
  shoelaceDirection,
  type CapStyleType,
  type Complex,
  type LineJointType,
} from "./utils.ts";

// --- constants -------------------------------------------------------------------------

// The engine's constants (`engine.constants()`), as values here: an import of @beff/aula does
// not load the engine. `constants.test.ts` checks that they are the engine's.
export const ORIGIN: Point = [0, 0];
export const UP: Point = [0, 1];
export const DOWN: Point = [0, -1];
export const LEFT: Point = [-1, 0];
export const RIGHT: Point = [1, 0];
export const UL: Point = [-1, 1];
export const UR: Point = [1, 1];
export const DL: Point = [-1, -1];
export const DR: Point = [1, -1];
export const FRAME_HEIGHT = 8;
/** The frame is 16:9. */
export const FRAME_WIDTH: number = (FRAME_HEIGHT * 16) / 9;
/** The width of a frame in pixels (854). */
export const PIXEL_WIDTH = 854;
export const WHITE: Color = "#FFFFFF";
/** The colour of a text and a shape that gives none: the theme's `picture.ink` of the video
 * that runs, white outside a run. */
export const ink = (..._args: Parameters<typeof engine.ink>): ReturnType<typeof engine.ink> => engine.ink();
export const BLACK: Color = "#000000";
/** Manim's `YELLOW` (`YELLOW_C`). */
export const YELLOW: Color = "#F7D96F";
/** Manim's `PURE_YELLOW`: the default colour of `Indicate`, `Flash`, `Circumscribe` and
 * `SurroundingRectangle`. */
export const PURE_YELLOW: Color = "#FFFF00";
export const PI = Math.PI;
export const TAU = 2 * Math.PI;
export const DEGREES = Math.PI / 180;
export const SMALL_BUFF = 0.1;
export const MED_SMALL_BUFF = 0.25;
export const MED_LARGE_BUFF = 0.5;
export const LARGE_BUFF = 1;
export const BOLD = "BOLD";
export const NORMAL = "NORMAL";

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
export function rawRate(f: RateFunc): RawRate {
  const name = rateNames.get(f);
  return name == null ? { tag: "custom", val: register(f) } : { tag: "named", val: name };
}

/** `f` on 0..1; 0 below and 1 above (Manim's `unit_interval`). */
function unitInterval(t: number, f: (t: number) => number): number {
  return t < 0 ? 0 : t > 1 ? 1 : f(t);
}
/** `f` on 0..1; 0 outside (Manim's `zero`). */
function zeroOutside(t: number, f: (t: number) => number): number {
  return t < 0 || t > 1 ? 0 : f(t);
}
function sigmoidOf(x: number): number {
  return 1 / (1 + Math.exp(-x));
}
/** Manim's `smooth(t, inflection)`, for an inflection that is not the engine's 10. */
function smoothWith(t: number, inflection: number): number {
  return unitInterval(t, (u) => {
    const error = sigmoidOf(-inflection / 2);
    return Math.min(Math.max((sigmoidOf(inflection * (u - 0.5)) - error) / (1 - 2 * error), 0), 1);
  });
}

export const linear: RateFunc = builtin("linear");
/** Slow at the start and the end (Manim `smooth`). The engine runs the default inflection 10. */
export function smooth(t: number, inflection = 10): number {
  return inflection === 10 ? engine.rateAt("smooth", t) : smoothWith(t, inflection);
}
rateNames.set(smooth, "smooth");
/** Manim `rush_into`: the first half of `smooth`, stretched. */
export function rushInto(t: number, inflection = 10): number {
  return inflection === 10 ? engine.rateAt("rush-into", t) : unitInterval(t, (u) => 2 * smoothWith(u / 2, inflection));
}
rateNames.set(rushInto, "rush-into");
/** Manim `rush_from`: the second half of `smooth`, stretched. */
export function rushFrom(t: number, inflection = 10): number {
  return inflection === 10
    ? engine.rateAt("rush-from", t)
    : unitInterval(t, (u) => 2 * smoothWith(u / 2 + 0.5, inflection) - 1);
}
rateNames.set(rushFrom, "rush-from");
export const slowInto: RateFunc = builtin("slow-into");
export const doubleSmooth: RateFunc = builtin("double-smooth");
/** Manim `there_and_back`: `smooth` to 1 at the middle, then back to 0. */
export function thereAndBack(t: number, inflection = 10): number {
  return inflection === 10
    ? engine.rateAt("there-and-back", t)
    : zeroOutside(t, (u) => smoothWith(u < 0.5 ? 2 * u : 2 * (1 - u), inflection));
}
rateNames.set(thereAndBack, "there-and-back");
/** Manim `there_and_back_with_pause`: there, a pause of `pauseRatio` of the time at 1, back. */
export function thereAndBackWithPause(t: number, pauseRatio = 1 / 3): number {
  if (pauseRatio === 1 / 3) return engine.rateAt("there-and-back-with-pause", t);
  return zeroOutside(t, (u) => {
    const a = 2 / (1 - pauseRatio);
    if (u < 0.5 - pauseRatio / 2) return smoothWith(a * u, 10);
    if (u < 0.5 + pauseRatio / 2) return 1;
    return smoothWith(a - a * u, 10);
  });
}
rateNames.set(thereAndBackWithPause, "there-and-back-with-pause");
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
const ID = Symbol("aula.mobjectId");
/** The run that made a Mobject ([`closeRun`]). */
const RUN = Symbol("aula.mobjectRun");
const ANIMATION = Symbol("aula.animation");

/** In a move, from its first part: the ids of the objects on the real clock and of their
 * members (`Chapter.closed`). The move code does not read or change them. */
let closed: ReadonlySet<number> = new Set();

/** The run: one pass of one chapter. It ends at `closeRun`, which frees its objects. */
let run = 0;
/** The run of a wrapper that the make function of `alwaysRedraw` made: the engine freed it
 * after its frame. */
const REDRAWN = -1;
/** The engine chapters of the run. */
const chapters: RawChapter[] = [];

/** `handle`, a new engine chapter of the run. */
function ofRun(handle: RawChapter): RawChapter {
  chapters.push(handle);
  return handle;
}

/** Ends the run: the engine drops its chapters and frees the content of each object that the
 * run made. A later use of one of these objects is an error. */
function closeRun(): void {
  run += 1;
  for (const handle of chapters.splice(0)) handle.close();
}

/** The run of one pass of a chapter: disposing it ends the run (`closeRun`). `renderChapter`,
 * `readChapter` and `checkChapter` hold it with `using`, so the run ends when they end, also after
 * an error: the garbage collector of the host does not free the engine memory in time. */
export function openRun(): Disposable {
  return { [Symbol.dispose]: closeRun };
}

/** The engine handle of a Mobject; an error when its run ended. */
export function raw(m: Mobject): RawMobject {
  if (m[RUN] === REDRAWN) {
    fault(
      `${m.name}: the make function of alwaysRedraw made this object for one frame, and the engine freed it after that frame`,
      "use the objects that the make function makes only in its return value; make an object to keep outside the make function",
    );
  }
  if (m[RUN] !== run) {
    fault(
      `${m.name}: this object was made by a run of a chapter that ended, and the engine freed it`,
      "make the objects of a chapter in its timeline function, not in a module or in an earlier chapter",
    );
  }
  return m[RAW];
}

function isPoint(v: unknown): v is Point {
  return Array.isArray(v) && v.length === 2 && typeof v[0] === "number" && typeof v[1] === "number";
}

/** An argument error with Manim's name of the function. */
export function wrong(label: string, message: string, hint?: string | null | undefined): never {
  return fault(`${label}: ${message}`, hint);
}

/** The Mobjects of rest arguments, arrays flattened. */
function mobjects(items: readonly Mobjects[]): RawMobject[] {
  return items.flatMap((v) => (v instanceof Mobject ? [raw(v)] : mobjects(v)));
}

/** An updater of a node: the function, its callback id, and whether it runs on the real
 * clock. */
interface UpdaterEntry {
  f: (m: Mobject, dt: number) => void;
  id: number;
  real: boolean;
}

/** The updaters that `addUpdater` gave each node, in order (Manim `updaters`). */
const updatersOf = new WeakMap<object, UpdaterEntry[]>();

/** The children of `m` become `list`, in order (Manim `m.submobjects = list`). */
function setSubmobjects(m: Mobject, list: readonly Mobject[]): void {
  for (const c of raw(m).children()) raw(m).remove(c);
  for (const c of list) raw(m).add(raw(c));
}

/** The start value of `seed`. */
const SEED = 0x6d2b79f5;
/** The state of `random`. Each chapter run sets it to `SEED` (`freshSeed`). */
let seed = SEED;
/** Starts `random` again from `SEED`: a run of a chapter or of the title card calls it before
 * it runs user code, so `shuffle` gives the same order in each run (#406). */
function freshSeed(): void {
  seed = SEED;
}
/** A number from 0 to 1 that is the same in each run (a fixed seed), for `shuffle`. */
function random(): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** `#RRGGBB` to channels 0..255. */
function rgbOf(c: Color): [number, number, number] {
  const n = Number.parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** The colour `alpha` of the way from `a` to `b` (Manim `interpolate_color`). */
function mixColor(a: Color, b: Color, alpha: number): Color {
  const [x, y] = [rgbOf(a), rgbOf(b)];
  const hex = x.map((v, i) =>
    Math.round(v + ((y[i] ?? v) - v) * alpha)
      .toString(16)
      .padStart(2, "0"),
  );
  return `#${hex.join("").toUpperCase()}`;
}

/** `n` colours evenly along the colours `colors` (Manim `color_gradient`). */
function colorsAlong(colors: readonly Color[], n: number): Color[] {
  if (colors.length === 1 || n === 1) return Array.from({ length: n }, () => colors[0] ?? WHITE);
  return Array.from({ length: n }, (_, i) => {
    const t = (i / (n - 1)) * (colors.length - 1);
    const k = Math.min(Math.floor(t), colors.length - 2);
    return mixColor(colors[k] ?? WHITE, colors[k + 1] ?? WHITE, t - k);
  });
}

/** The curves of control points, four for each curve. */
function curvesOf(controls: readonly Point[]): Point[][] {
  const out: Point[][] = [];
  for (let i = 0; i + 3 < controls.length; i += 4) out.push(controls.slice(i, i + 4));
  return out;
}

/** The point of cubic `c` at `t`. */
function bezierAt(c: readonly Point[], t: number): Point {
  const [a = ORIGIN, b = ORIGIN, d = ORIGIN, e = ORIGIN] = c;
  const u = 1 - t;
  const k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return [
    (k[0] ?? 0) * a[0] + (k[1] ?? 0) * b[0] + (k[2] ?? 0) * d[0] + (k[3] ?? 0) * e[0],
    (k[0] ?? 0) * a[1] + (k[1] ?? 0) * b[1] + (k[2] ?? 0) * d[1] + (k[3] ?? 0) * e[1],
  ];
}

/** The points with `n` more curves: each curve is cut into equal pieces, the first curves
 * into more (Manim `insert_n_curves_to_point_list` with `bezier_remap`). The Rust engine
 * owns the insert. */
function insertCurves(n: number, controls: readonly Point[]): Point[] {
  return engine.insertCurves([...controls], n);
}

/** The subpaths of control points: a curve that does not start where the last one ended
 * starts a new one (Manim `get_subpaths_from_points`). */
function subpathsOf(controls: readonly Point[]): Point[][] {
  const out: Point[][] = [];
  for (const c of curvesOf(controls)) {
    const last = out.at(-1);
    const end = last?.at(-1);
    if (last != null && end != null && c[0] != null && norm(sub(end, c[0])) < 1e-6) last.push(...c);
    else out.push([...c]);
  }
  return out;
}

/** Subpath `n`, or a point curve at the last point when there is no subpath `n` (Manim
 * `align_points`). */
function nthSubpath(list: readonly Point[][], n: number): Point[] {
  const last = list.at(-1)?.at(-1) ?? ORIGIN;
  return list[n] ?? [last, last, last, last];
}

/** The count of rows or columns of `arrangeInGrid`: given, or from the alignments or sizes. */
function gridSize(
  n?: number | null | undefined,
  alignments?: string | null | undefined,
  sizes?: readonly unknown[] | null | undefined,
): number | undefined | null {
  return n ?? alignments?.length ?? sizes?.length;
}

/** The points after the last whole curve of each node: a path that `startNewPath` started
 * (Manim's points that are not a whole curve). A copy does not keep them. */
const pendingOf = new WeakMap<object, Point[]>();

/** The fill and stroke of `setStyle` and `getStyle` (Manim's keyword arguments). */
export interface StyleSettings {
  fillColor?: Color | null | undefined;
  fillOpacity?: number | null | undefined;
  strokeColor?: Color | null | undefined;
  strokeWidth?: number | null | undefined;
  strokeOpacity?: number | null | undefined;
}

/** `#RRGGBB` to channels 0..1. */
function rgbUnit(c: Color): [number, number, number] {
  const [r, g, b] = rgbOf(c);
  return [r / 255, g / 255, b / 255];
}

const CAP_OF: Record<RawCapStyle, CapStyleType> = { auto: "AUTO", round: "ROUND", butt: "BUTT", square: "SQUARE" };
const JOINT_OF: Record<RawJointType, LineJointType> = { auto: "AUTO", round: "ROUND", bevel: "BEVEL", miter: "MITER" };

function capName(c: CapStyleType): RawCapStyle {
  const names: Record<CapStyleType, RawCapStyle> = { AUTO: "auto", ROUND: "round", BUTT: "butt", SQUARE: "square" };
  return names[c];
}
function jointName(j: LineJointType): RawJointType {
  const names: Record<LineJointType, RawJointType> = { AUTO: "auto", ROUND: "round", BEVEL: "bevel", MITER: "miter" };
  return names[j];
}

/** The VMobject settings that a copy keeps (Manim copies every attribute). */
function copySettings(from: Mobject, to: Mobject): void {
  to.preFunctionHandleToAnchorScaleFactor = from.preFunctionHandleToAnchorScaleFactor;
  to.makeSmoothAfterApplyingFunctions = from.makeSmoothAfterApplyingFunctions;
  to.toleranceForPointEquality = from.toleranceForPointEquality;
  to.closeNewPoints = from.closeNewPoints;
}

/** An invisible mobject with one point (Manim `VectorizedPoint`). */
function pointMobject(location: Point): Mobject {
  const p = wrap(engine.vGroup([]));
  p.setPoints([location]);
  raw(p).setFill(undefined, 0, true);
  raw(p).setStroke(undefined, 0, 0, true);
  return p;
}

/** The point about which `applyPointsFunctionAboutPoint` and its callers work. */
function aboutOf(m: Mobject, aboutPoint: Point | undefined | null, aboutEdge: Point | undefined | null): Point {
  return aboutPoint ?? m.getCriticalPoint(aboutEdge ?? ORIGIN);
}

/** The point options of the methods that change points (Manim `about_point`, `about_edge`). */
export interface AboutOptions {
  aboutPoint?: Point | null | undefined;
  aboutEdge?: Point | null | undefined;
}

/** The options of `arrangeInGrid` (Manim's keyword arguments). */
export interface GridOptions {
  rows?: number | null | undefined;
  cols?: number | null | undefined;
  /** The gap between cells, or `[horizontal, vertical]`. */
  buff?: number | readonly [number, number] | null | undefined;
  cellAlignment?: Point | null | undefined;
  /** One character for each row, top to bottom: `u` up, `c` centre, `d` down. */
  rowAlignments?: string | null | undefined;
  /** One character for each column, left to right: `l` left, `c` centre, `r` right. */
  colAlignments?: string | null | undefined;
  /** A height for each row, top to bottom; undefined fits the row. */
  rowHeights?: readonly (number | undefined | null)[] | null | undefined;
  /** A width for each column, left to right; undefined fits the column. */
  colWidths?: readonly (number | undefined | null)[] | null | undefined;
  /** The fill order: "rd" (the default), "dr", "ld", "dl", "ru", "ur", "lu" or "ul". */
  flowOrder?: "rd" | "dr" | "ld" | "dl" | "ru" | "ur" | "lu" | "ul" | null | undefined;
}

/** The radial gradient options (Manim `set_colors_by_radial_gradient`). */
export interface RadialGradientOptions {
  center?: Point | null | undefined;
  radius?: number | null | undefined;
  innerColor?: Color | null | undefined;
  outerColor?: Color | null | undefined;
}

/** The options of `addBackgroundRectangle` (Manim's keyword arguments). */
export interface BackgroundRectangleOptions {
  color?: Color | null | undefined;
  opacity?: number | null | undefined;
  buff?: number | null | undefined;
}

/** The attributes that `set` changes (Manim `set(**kwargs)`). */
export interface MobjectAttributes {
  width?: number | null | undefined;
  height?: number | null | undefined;
  name?: string | null | undefined;
  zIndex?: number | null | undefined;
  target?: Mobject | null | undefined;
}

/** The one wrapper of each live node, by `id()`. A live wrapper holds its node, so the id of a
 * live wrapper is not used by another node. */
const wrappers = new Map<number, WeakRef<Mobject>>();
const collected = new FinalizationRegistry<number>((id) => {
  if (wrappers.get(id)?.deref() == null) wrappers.delete(id);
});

/** The wrapper of the node of `handle`: the one that exists, or a new Mobject. An unused
 * handle is freed when it is collected (jco's dispose of a handle from a list frees the
 * wrong handle). */
export function wrap(handle: RawMobject): Mobject {
  return wrappers.get(handle.id())?.deref() ?? new Mobject(handle);
}

/** The handles that came in a list (`children`, `family`, `mobjects`): jco's dispose of one of
 * them frees the wrong handle, so only the garbage collector frees them. */
const listed = new WeakSet<RawMobject>();

/** `wrap` of a handle from a list. */
function wrapListed(handle: RawMobject): Mobject {
  listed.add(handle);
  return wrap(handle);
}

/** The wrappers that the make function of the `alwaysRedraw` that runs made, or undefined. */
let redrawing: Mobject[] | undefined | null;

/** Runs `make` (the make function of `alwaysRedraw`), hands its result to the engine, and frees
 * each wrapper that `make` made: it leaves `wrappers`, and its handle is dropped. A chapter
 * runs in one JS job, and a `WeakRef` keeps its target alive to the end of the job, so without
 * this each frame of a redraw keeps its objects (and the arguments of their handles, such as the
 * points of a path) to the end of the chapter (#885). */
function redraw(make: () => Mobject): void {
  const outer = redrawing;
  const made: Mobject[] = [];
  redrawing = made;
  try {
    engine.redrawn(raw(make()));
  } finally {
    redrawing = outer;
    for (const m of made) {
      if (wrappers.get(m[ID])?.deref() === m) wrappers.delete(m[ID]);
      m[RUN] = REDRAWN;
      if (!listed.has(m[RAW])) m[RAW][Symbol.dispose]();
    }
  }
}

/** An integer property key, as Python indexes (negative from the end). */
const INDEX = /^-?\d+$/;

/** `group[i]`: child `i` (negative from the end), or undefined. */
const indexing: ProxyHandler<Mobject> = {
  get(target, key, receiver) {
    if (closed.size > 0 && typeof key === "string" && closed.has(target[ID])) {
      fault(
        `${key}: this object runs on the real clock, so a move cannot read or change it after its first part`,
        "Animate a ValueTracker that its updater reads (for example a rate or an opacity), then `s.remove` the object. If the object does not move by itself in a hold, give it an updater without `dt`.",
      );
    }
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the receiver is the Proxy of this Mobject
    if (typeof key === "string" && INDEX.test(key)) return (receiver as Mobject).split().at(Number(key));
    const value: unknown = Reflect.get(target, key, receiver);
    if (typeof value !== "function" || typeof key !== "string" || !isMethod(target, key)) return value;
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the receiver is the Proxy of this Mobject, and a method takes any arguments
    return bound(receiver as Mobject, key, value as (...args: never[]) => unknown);
  },
};

/** The Mobject of a method that `mob.method` gave (Python's `method.__self__`). */
export const METHOD_SELF = Symbol("aula.methodSelf");
/** The unbound function of such a method (Python's `method.__func__`). */
export const METHOD_FUNC = Symbol("aula.methodFunc");

/** A method of a Mobject, bound to it: `m.ApplyMethod(mob.shift, m.UP)` and `m.always(mob.nextTo,
 * …)` find the Mobject, as Python's bound methods do. */
export interface BoundMethod {
  (...args: never[]): unknown;
  readonly [METHOD_SELF]: Mobject;
  readonly [METHOD_FUNC]: (...args: never[]) => unknown;
}

const boundMethods = new WeakMap<Mobject, Map<string, BoundMethod>>();

/** True when `key` is a method of the class of `target` (not a getter, not the constructor). */
function isMethod(target: object, key: string): boolean {
  if (key === "constructor") return false;
  for (let o: object | null | undefined = Object.getPrototypeOf(target); o != null; o = Object.getPrototypeOf(o)) {
    const d = Object.getOwnPropertyDescriptor(o, key);
    if (d != null) return typeof d.value === "function";
  }
  return false;
}

function bound(self: Mobject, key: string, f: (...args: never[]) => unknown): BoundMethod {
  let methods = boundMethods.get(self);
  if (methods == null) {
    methods = new Map();
    boundMethods.set(self, methods);
  }
  const known = methods.get(key);
  if (known != null && known[METHOD_FUNC] === f) return known;
  const method = Object.assign((...args: never[]): unknown => Reflect.apply(f, self, args), {
    [METHOD_SELF]: self,
    [METHOD_FUNC]: f,
  });
  methods.set(key, method);
  return method;
}

/** One node of the picture tree. Each node has one Mobject: `group[0] === circle` when `circle`
 * is the first child of `group`. As in Manim, `mob[i]`, `length` and `for (const m of mob)` use
 * `split()`: the node itself when it has points of its own, then its children. Methods that
 * change it return it, so they chain. */
export class Mobject {
  /** @internal */
  readonly [RAW]: RawMobject;
  /** The id of the node.
   * @internal */
  readonly [ID]: number;
  /** The run that made it (`REDRAWN` after `alwaysRedraw` freed it).
   * @internal */
  [RUN]: number;
  /** Item `i` of `split()` (Manim `mob[i]`); negative counts from the end. */
  readonly [index: number]: Mobject;
  /** Manim's `name`: "Mobject" unless the options give one. */
  name = "Mobject";
  /** Manim's VMobject settings: `applyFunction` first moves each handle this fraction of the way
   * to its anchor, and then back. */
  preFunctionHandleToAnchorScaleFactor = 0.01;
  /** True: `applyFunction` ends with `makeSmooth`. */
  makeSmoothAfterApplyingFunctions = false;
  /** The distance at which `considerPointsEquals` takes two points as equal. */
  toleranceForPointEquality = 1e-6;
  /** Manim's `close_new_points`. Only Manim's OpenGL renderer reads it. */
  closeNewPoints = false;

  /** Only aula makes a Mobject (`m.Mobject(opts)`, `m.Square(…)`, …): no value is a `never`, so
   * `new` is a type error, as it is an error when the code runs. */
  constructor(handle: never);
  /** @internal */
  constructor(handle: RawMobject);
  constructor(handle: RawMobject) {
    this[RAW] = handle;
    this[RUN] = run;
    this[ID] = handle.id();
    const self = new Proxy(this, indexing);
    wrappers.set(handle.id(), new WeakRef(self));
    collected.register(self, handle.id());
    redrawing?.push(self);
    // oxlint-disable-next-line no-constructor-return -- the Proxy gives `group[i]`; it is the one wrapper of the node
    return self;
  }

  // tree
  /** The children (Manim `submobjects`). */
  get submobjects(): Mobject[] {
    return raw(this).children().map(wrapListed);
  }
  /** The number of items of `split()` (Manim `len(mob)`). */
  get length(): number {
    return this.split().length;
  }
  /** The items of `split()`, in order (Manim `for m in mob`). */
  *[Symbol.iterator](): Iterator<Mobject> {
    yield* this.split();
  }
  add(...items: Mobjects[]): this {
    for (const m of mobjects(items)) raw(this).add(m);
    return this;
  }
  remove(...items: Mobjects[]): this {
    for (const m of mobjects(items)) raw(this).remove(m);
    return this;
  }
  /** This node and every descendant, depth first. `recurse` has no effect, as in Manim. */
  // oxlint-disable-next-line no-unused-vars -- Manim's parameter, which has no effect in Manim either
  getFamily(recurse = true): Mobject[] {
    return raw(this).family().map(wrapListed);
  }
  /** The family members that have points of their own (Manim `family_members_with_points`). */
  familyMembersWithPoints(): Mobject[] {
    return this.getFamily().filter((m) => m.hasPoints());
  }
  /** Puts `mobject` at child `index` (Manim `insert`). */
  insert(index: number, mobject: Mobject): this {
    const list = this.submobjects.filter((c) => c !== mobject);
    list.splice(index, 0, mobject);
    setSubmobjects(this, list);
    return this;
  }
  /** Puts the mobjects first among the children, in their order (Manim `add_to_back`). */
  addToBack(...items: Mobject[]): this {
    const front = [...new Set(items)];
    setSubmobjects(this, [...front, ...this.submobjects.filter((c) => !front.includes(c))]);
    return this;
  }
  /** Sets attributes: `set({ width: 3, zIndex: 2 })` (Manim `set(**kwargs)`). */
  set(attributes: MobjectAttributes): this {
    for (const [key, value] of Object.entries(attributes)) Reflect.set(this, key, value);
    return this;
  }
  /** The children that have points or children (Manim `nonempty_submobjects`). */
  nonemptySubmobjects(): Mobject[] {
    return this.submobjects.filter((c) => c.hasPoints() || c.length > 0);
  }
  /** `[this]` if it has points of its own, then the children (Manim `split`). */
  split(): Mobject[] {
    return [...(this.hasPoints() ? [this] : []), ...this.submobjects];
  }
  /** The group class of this mobject: `m.VGroup` (Manim `get_group_class`). */
  getGroupClass(): typeof VGroup {
    return VGroup;
  }
  /** The base class of this mobject: `m.VMobject` (Manim `get_mobject_type_class`). */
  getMobjectTypeClass(): typeof VMobject {
    return VMobject;
  }
  /** True when the node has points of its own. */
  hasPoints(): boolean {
    return raw(this).hasPoints() || (pendingOf.get(this)?.length ?? 0) > 0;
  }
  /** True when the node has no points of its own (Manim `has_no_points`). */
  hasNoPoints(): boolean {
    return !this.hasPoints();
  }
  /** The number of own control points (Manim `get_num_points`). */
  getNumPoints(): number {
    return this.getPoints().length;
  }
  /** The names of the point arrays: `["points"]` (Manim `get_array_attrs`). */
  getArrayAttrs(): string[] {
    return ["points"];
  }
  /** Changes the own points with `func` (Manim `apply_over_attr_arrays`). */
  applyOverAttrArrays(func: (points: Point[]) => Point[]): this {
    return this.setPoints(func(this.getPoints()));
  }
  /** The points of the whole family (Manim `get_merged_array("points")`). */
  getMergedArray(arrayAttr: "points" = "points"): Point[] {
    if (arrayAttr !== "points") wrong("getMergedArray", `the only array is "points"; got ${JSON.stringify(arrayAttr)}`);
    return this.getFamily().flatMap((m) => m.getPoints());
  }
  /** The points of the whole family (Manim `get_all_points`). */
  getAllPoints(): Point[] {
    return this.getMergedArray("points");
  }
  /** The anchors of the family: the points that set the bounds (Manim
   * `get_points_defining_boundary`). */
  getPointsDefiningBoundary(): Point[] {
    return this.getFamily().flatMap((m) => curvesOf(m.getPoints()).flatMap((c) => [c[0] ?? ORIGIN, c[3] ?? ORIGIN]));
  }
  /** `reduceFunc` of the coordinates `dim` of the boundary points; 0 without points (Manim
   * `reduce_across_dimension`). */
  reduceAcrossDimension(reduceFunc: (values: number[]) => number, dim: number): number {
    const boundary = this.getPointsDefiningBoundary();
    if (boundary.length === 0) return 0;
    return reduceFunc(boundary.map((p) => p[dim === 0 ? 0 : 1]));
  }
  copy(): Mobject {
    const c = wrap(raw(this).copy());
    c.name = this.name;
    copySettings(this, c);
    return c;
  }

  // measuring
  /** `[[minX, minY], [maxX, maxY]]`, or undefined without points. */
  bounds(): [Point, Point] | undefined | null {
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
  /** The x of the critical point in `direction` (Manim `get_x`). */
  getX(direction: Point = ORIGIN): number {
    return this.getCoord(0, direction);
  }
  /** The y of the critical point in `direction` (Manim `get_y`). */
  getY(direction: Point = ORIGIN): number {
    return this.getCoord(1, direction);
  }
  /** Coordinate `dim` (0 x, 1 y) of the critical point in `direction` (Manim `get_coord`). */
  getCoord(dim: number, direction: Point = ORIGIN): number {
    return this.getExtremumAlongDim({ dim, key: direction[dim === 0 ? 0 : 1] });
  }
  /** The min (`key` < 0), the middle (0) or the max (> 0) of coordinate `dim` of `points`
   * (default: the boundary points) (Manim `get_extremum_along_dim`). */
  getExtremumAlongDim(
    opts: {
      points?: readonly Point[] | null | undefined;
      dim?: number | null | undefined;
      key?: number | null | undefined;
    } = {},
  ): number {
    const { points: given, dim: dimValue = 0, key: keyValue = 0 } = opts;
    const dim = dimValue ?? 0;
    const key = keyValue ?? 0;
    if (given == null) {
      const c = this.getCriticalPoint(dim === 0 ? [key, 0] : [0, key]);
      return c[dim === 0 ? 0 : 1];
    }
    const values = given.map((p) => p[dim === 0 ? 0 : 1]);
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    return key < 0 ? lo : key === 0 ? (lo + hi) / 2 : hi;
  }
  /** The size along `dim`: 0 the width, 1 the height (Manim `length_over_dim`). */
  lengthOverDim(dim: number): number {
    return dim === 0 ? this.width : this.height;
  }
  /** The mean of the points of the family (Manim `get_center_of_mass`). */
  getCenterOfMass(): Point {
    const all = this.getAllPoints();
    if (all.length === 0) return ORIGIN;
    return mul(all.reduce(add, ORIGIN), 1 / all.length);
  }
  /** The boundary point that is farthest in `direction` (Manim `get_boundary_point`). */
  getBoundaryPoint(direction: Point): Point {
    let best: Point = ORIGIN;
    let most = -Infinity;
    for (const p of this.getPointsDefiningBoundary()) {
      const d = p[0] * direction[0] + p[1] * direction[1];
      if (d > most) [best, most] = [p, d];
    }
    return best;
  }
  /** The point halfway along the path (Manim `get_midpoint`). */
  getMidpoint(): Point {
    return this.pointFromProportion(0.5);
  }
  /** `[getStart(), getEnd()]` (Manim `get_start_and_end`). */
  getStartAndEnd(): [Point, Point] {
    return [this.getStart(), this.getEnd()];
  }
  /** The proportion of the path's length at `point`, which must be on the path (Manim
   * `proportion_from_point`). */
  proportionFromPoint(point: Point): number {
    const curves = this.getCubicBezierTuples();
    const steps = 64;
    const lengths = curves.map((c) => {
      let length = 0;
      for (let i = 0; i < steps; i++) length += norm(sub(bezierAt(c, (i + 1) / steps), bezierAt(c, i / steps)));
      return length;
    });
    const total = lengths.reduce((a, b) => a + b, 0);
    let before = 0;
    for (const [i, c] of curves.entries()) {
      for (let k = 0; k <= steps; k++) {
        let t = k / steps;
        // Refine the nearest sample by halving the step.
        let h = 1 / steps;
        for (let r = 0; r < 30; r++) {
          h /= 2;
          const [a, b] = [Math.max(0, t - h), Math.min(1, t + h)];
          const best = [a, t, b].reduce((x, y) =>
            norm(sub(bezierAt(c, y), point)) < norm(sub(bezierAt(c, x), point)) ? y : x,
          );
          t = best;
        }
        if (norm(sub(bezierAt(c, t), point)) < 1e-6) {
          let partial = 0;
          const n = Math.max(1, Math.round(t * steps));
          for (let j = 0; j < n; j++) partial += norm(sub(bezierAt(c, ((j + 1) * t) / n), bezierAt(c, (j * t) / n)));
          return total === 0 ? 0 : (before + partial) / total;
        }
      }
      before += lengths[i] ?? 0;
    }
    return wrong("proportionFromPoint", `the point [${point.join(", ")}] is not on the path`);
  }
  /** `nPieces` copies of the own path, each one piece of it, as a VGroup (Manim
   * `get_pieces`). */
  getPieces(nPieces: number): Mobject {
    const template = this.copy();
    setSubmobjects(template, []);
    return VGroup(
      Array.from({ length: nPieces }, (_, i) =>
        template.copy().pointwiseBecomePartial(this, i / nPieces, (i + 1) / nPieces),
      ),
    );
  }
  /** The own path becomes the part of `mobject`'s own path from proportion `a` to `b`
   * (Manim `pointwise_become_partial`). */
  pointwiseBecomePartial(mobject: Mobject, a: number, b: number): this {
    raw(this).pointwiseBecomePartial(raw(mobject), a, b);
    return this;
  }
  /** The point that orders this mobject among equal `zIndex` values: its center (Manim
   * `get_z_index_reference_point`). */
  getZIndexReferencePoint(): Point {
    return this.getCenter();
  }
  /** Manim's `z_index`: the frame draws the members of the stage sorted by it. */
  get zIndex(): number {
    return raw(this).zIndex();
  }
  set zIndex(value: number) {
    raw(this).setZIndex(value, false);
  }
  /** Sets `zIndex` of the family, or of this node only (Manim `set_z_index`). A higher value is
   * drawn on top; equal values keep the order of the stage. */
  setZIndex(zIndexValue: number, opts: { family?: boolean | null | undefined } = {}): this {
    raw(this).setZIndex(zIndexValue, opts.family ?? true);
    return this;
  }
  /** True when the mobject is fully outside the frame (Manim `is_off_screen`). */
  isOffScreen(): boolean {
    return (
      this.left() > FRAME_WIDTH / 2 ||
      this.right() < -FRAME_WIDTH / 2 ||
      this.bottom() > FRAME_HEIGHT / 2 ||
      this.top() < -FRAME_HEIGHT / 2
    );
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
  /** Moves along `dim` (0 x, 1 y) so that the critical point in `direction` has coordinate
   * `value` (Manim `set_coord`). */
  setCoord(value: number, dim: number, direction: Point = ORIGIN): this {
    const d = value - this.getCoord(dim, direction);
    return this.shift(dim === 0 ? [d, 0] : [0, d]);
  }
  /** Moves along x so that the critical point in `direction` has x `x` (Manim `set_x`). */
  setX(x: number, direction: Point = ORIGIN): this {
    return this.setCoord(x, 0, direction);
  }
  /** Moves along y so that the critical point in `direction` has y `y` (Manim `set_y`). */
  setY(y: number, direction: Point = ORIGIN): this {
    return this.setCoord(y, 1, direction);
  }
  /** Maps every point of the family through `function`, about `aboutPoint` (the origin by
   * default) or the critical point `aboutEdge` (Manim `apply_function`). */
  applyFunction(func: (p: Point) => Point, opts: AboutOptions = {}): this {
    const about =
      opts.aboutPoint == null && opts.aboutEdge == null ? ORIGIN : aboutOf(this, opts.aboutPoint, opts.aboutEdge);
    const factor = this.preFunctionHandleToAnchorScaleFactor;
    this.scaleHandleToAnchorDistances(factor);
    const id = register((p: Point) => add(func(sub(p, about)), about));
    raw(this).applyPoints(id);
    this.scaleHandleToAnchorDistances(1 / factor);
    if (this.makeSmoothAfterApplyingFunctions) this.makeSmooth();
    return this;
  }
  /** Moves the center to `function(center)` (Manim `apply_functo_position`). */
  applyFunctionToPosition(func: (p: Point) => Point): this {
    return this.moveTo(func(this.getCenter()));
  }
  /** Moves the center of each child through `function` (Manim
   * `apply_functo_submobject_positions`). */
  applyFunctionToSubmobjectPositions(func: (p: Point) => Point): this {
    for (const c of this.submobjects) c.applyFunctionToPosition(func);
    return this;
  }
  /** Maps the points by a 2 x 2 matrix (or the top-left of a 3 x 3 one), about the origin by
   * default (Manim `apply_matrix`). */
  applyMatrix(matrix: readonly (readonly number[])[], opts: AboutOptions = {}): this {
    const [a = 1, b = 0] = matrix[0] ?? [];
    const [c = 0, d = 1] = matrix[1] ?? [];
    return this.applyFunction(([x, y]) => [a * x + b * y, c * x + d * y], opts);
  }
  /** Maps the points as complex numbers `m.Complex`, `[re, im]` (Manim `apply_complex_function`). */
  applyComplexFunction(func: (z: Complex) => Complex, opts: AboutOptions = {}): this {
    return this.applyFunction((p) => {
      const [re, im] = func(p);
      return [re, im];
    }, opts);
  }
  /** Changes the own points of each family member with `func`, about `aboutPoint` or the
   * critical point `aboutEdge` (the center by default) (Manim
   * `apply_points_funcabout_point`). */
  applyPointsFunctionAboutPoint(func: (points: Point[]) => Point[], opts: AboutOptions = {}): this {
    const about = aboutOf(this, opts.aboutPoint, opts.aboutEdge);
    for (const m of this.familyMembersWithPoints()) {
      const moved = func(m.getPoints().map((p) => sub(p, about)));
      m.setPoints(moved.map((p) => add(p, about)));
    }
    return this;
  }
  /** Reverses the order of the points of each family member (Manim `reverse_points`). */
  reversePoints(): this {
    for (const m of this.familyMembersWithPoints()) m.setPoints(m.getPoints().toReversed());
    return this;
  }
  /** Repeats the points of each family member `count` times (Manim `repeat`). */
  repeat(count: number): this {
    for (const m of this.familyMembersWithPoints()) {
      const own = m.getPoints();
      m.setPoints(Array.from({ length: count }, () => own).flat());
    }
    return this;
  }
  /** The own points of each family member take those of `mobject`'s family, member by member;
   * the style stays (Manim `match_points`). */
  matchPoints(mobject: Mobject, _opts: { copySubmobjects?: boolean | null | undefined } = {}): this {
    const theirs = mobject.getFamily();
    this.getFamily().forEach((m, i) => {
      const other = theirs[i];
      if (other != null) m.setPoints(other.getPoints());
    });
    return this;
  }
  shift(vector: Point): this {
    raw(this).shift(vector);
    return this;
  }
  /** Scales about `aboutPoint` or the critical point `aboutEdge` (the center by default). With
   * `scaleStroke`, the stroke widths scale too. */
  scale(scaleFactor: number, opts: AboutOptions & { scaleStroke?: boolean | null | undefined } = {}): this {
    const o = opts;
    if (o.scaleStroke === true) {
      for (const m of this.getFamily())
        m.setStroke({ width: Math.abs(scaleFactor) * m.getStrokeWidth(), family: false });
    }
    if (o.aboutPoint != null) raw(this).scaleAbout(scaleFactor, o.aboutPoint ?? ORIGIN);
    else if (o.aboutEdge != null) raw(this).scaleAboutEdge(scaleFactor, o.aboutEdge ?? ORIGIN);
    else raw(this).scale(scaleFactor);
    return this;
  }
  /** Stretches axis `dim` (0 x, 1 y) by `factor` about `aboutPoint` or the critical point
   * `aboutEdge` (the center by default). */
  stretch(factor: number, dim: number, opts: AboutOptions = {}): this {
    if (opts.aboutPoint != null) return this.stretchAboutPoint(factor, dim, opts.aboutPoint);
    raw(this).stretch(factor, dim, opts.aboutEdge ?? ORIGIN);
    return this;
  }
  /** Stretches axis `dim` by `factor` about `point` (Manim `stretch_about_point`). */
  stretchAboutPoint(factor: number, dim: number, point: Point): this {
    return this.applyPointsFunctionAboutPoint(
      (ps) => ps.map(([x, y]) => (dim === 0 ? [x * factor, y] : [x, y * factor])),
      { aboutPoint: point },
    );
  }
  /** Scales (or with `stretch`, stretches) so that the size along `dim` is `length` (Manim
   * `rescale_to_fit`). A mobject with no size there does not change. */
  rescaleToFit(length: number, dim: number, opts: AboutOptions & { stretch?: boolean | null | undefined } = {}): this {
    const { stretch: stretchValue = false, ...about } = opts;
    const stretch = stretchValue ?? false;
    const old = this.lengthOverDim(dim);
    if (old === 0) return this;
    return stretch ? this.stretch(length / old, dim, about) : this.scale(length / old, about);
  }
  /** Scales the group by `factor` and each child by `1 / factor`: the children move apart
   * (Manim `space_out_submobjects`). */
  spaceOutSubmobjects(factor = 1.5, opts: AboutOptions = {}): this {
    this.scale(factor, opts);
    for (const c of this.submobjects) c.scale(1 / factor);
    return this;
  }
  stretchToFitHeight(height: number, opts: { aboutEdge?: Point | null | undefined } = {}): this {
    raw(this).stretchToFitHeight(height, opts.aboutEdge ?? ORIGIN);
    return this;
  }
  stretchToFitWidth(width: number, opts: { aboutEdge?: Point | null | undefined } = {}): this {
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
  /** Rotates counter-clockwise by `angle` about `aboutPoint` or the critical point
   * `aboutEdge` (the center by default). */
  rotate(angle: number, opts: AboutOptions = {}): this {
    if (opts.aboutPoint == null && opts.aboutEdge == null) raw(this).rotate(angle);
    else raw(this).rotateAbout(angle, aboutOf(this, opts.aboutPoint, opts.aboutEdge));
    return this;
  }
  /** Rotates about the origin (Manim `rotate_about_origin`). */
  rotateAboutOrigin(angle: number): this {
    return this.rotate(angle, { aboutPoint: ORIGIN });
  }
  /** Mirrors the mobject across the line through its center (or `aboutPoint`, or the critical
   * point `aboutEdge`) in the direction `axis` (Manim `flip`: a half turn about `axis`). */
  flip(axis: Point = UP, opts: AboutOptions = {}): this {
    const n = norm(axis);
    if (n === 0) return wrong("flip", "axis must not be [0, 0]");
    const [ux, uy] = mul(axis, 1 / n);
    return this.applyPointsFunctionAboutPoint(
      (ps) => ps.map(([x, y]) => [(2 * ux * ux - 1) * x + 2 * ux * uy * y, 2 * ux * uy * x + (2 * uy * uy - 1) * y]),
      opts,
    );
  }
  /** Moves the critical point `alignedEdge` of the mobject onto the point, or onto the same
   * critical point of the mobject. `coorMask` `[1, 0]` moves along x only. */
  moveTo(
    pointOrMobject: Point | Mobject,
    opts: { alignedEdge?: Point | null | undefined; coorMask?: Point | null | undefined } = {},
  ): this {
    const { alignedEdge: alignedEdgeValue = ORIGIN, coorMask: coorMaskValue = [1, 1] } = opts;
    const alignedEdge = alignedEdgeValue ?? ORIGIN;
    const coorMask = coorMaskValue ?? [1, 1];
    const target = pointOrMobject instanceof Mobject ? pointOrMobject.getCriticalPoint(alignedEdge) : pointOrMobject;
    const here = this.getCriticalPoint(alignedEdge);
    return this.shift([(target[0] - here[0]) * coorMask[0], (target[1] - here[1]) * coorMask[1]]);
  }
  /** Puts the mobject `buff` away from `mobjectOrPoint` in `direction`. With `alignedEdge`,
   * the edges of both in that direction line up (Manim `aligned_edge`).
   * `submobjectToAlign` or `indexOfSubmobjectToAlign` lines up a child in place of the whole;
   * `coorMask` `[1, 0]` moves along x only. */
  nextTo(
    mobjectOrPoint: Mobject | Point,
    direction: Point = RIGHT,
    opts: {
      buff?: number | null | undefined;
      alignedEdge?: Point | null | undefined;
      submobjectToAlign?: Mobject | null | undefined;
      indexOfSubmobjectToAlign?: number | null | undefined;
      coorMask?: Point | null | undefined;
    } = {},
  ): this {
    const {
      buff: buffValue = MED_SMALL_BUFF,
      alignedEdge: alignedEdgeValue = ORIGIN,
      submobjectToAlign,
      indexOfSubmobjectToAlign,
      coorMask: coorMaskValue = [1, 1],
    } = opts;
    const buff = buffValue ?? MED_SMALL_BUFF;
    const alignedEdge = alignedEdgeValue ?? ORIGIN;
    const coorMask = coorMaskValue ?? [1, 1];
    const child = (m: Mobject, i: number): Mobject =>
      m.submobjects.at(i) ?? wrong("nextTo", `the Mobject has no submobject ${String(i)}`);
    let target: Point;
    if (mobjectOrPoint instanceof Mobject) {
      const aligner =
        indexOfSubmobjectToAlign == null ? mobjectOrPoint : child(mobjectOrPoint, indexOfSubmobjectToAlign);
      target = aligner.getCriticalPoint(add(alignedEdge, direction));
    } else target = mobjectOrPoint;
    const own = submobjectToAlign ?? (indexOfSubmobjectToAlign == null ? this : child(this, indexOfSubmobjectToAlign));
    const here = own.getCriticalPoint(sub(alignedEdge, direction));
    const v = add(sub(target, here), mul(direction, buff));
    return this.shift([v[0] * coorMask[0], v[1] * coorMask[1]]);
  }
  /** Moves the critical point in `direction` to the frame edge, `buff` inside (Manim
   * `align_on_border`). */
  alignOnBorder(direction: Point, buff = MED_LARGE_BUFF): this {
    const here = this.getCriticalPoint(direction);
    const v = [0, 1].map((k) => {
      const d = direction[k] ?? 0;
      const sign = Math.sign(d);
      const half = k === 0 ? FRAME_WIDTH / 2 : FRAME_HEIGHT / 2;
      return (sign * half - (here[k] ?? 0) - buff * d) * Math.abs(sign);
    });
    return this.shift([v[0] ?? 0, v[1] ?? 0]);
  }
  /** Moves the mobject inside the frame where an edge is past it, `buff` from the edge
   * (Manim `shift_onto_screen`). */
  shiftOntoScreen(opts: { buff?: number | null | undefined } = {}): this {
    const { buff: buffValue = MED_LARGE_BUFF } = opts;
    const buff = buffValue ?? MED_LARGE_BUFF;
    for (const v of [UP, DOWN, LEFT, RIGHT]) {
      const dim = v[0] === 0 ? 1 : 0;
      const max = (dim === 0 ? FRAME_WIDTH / 2 : FRAME_HEIGHT / 2) - buff;
      const edge = this.getEdgeCenter(v);
      if (edge[0] * v[0] + edge[1] * v[1] > max) this.toEdge(v, { buff });
    }
    return this;
  }
  toCorner(corner: Point = DL, opts: { buff?: number | null | undefined } = {}): this {
    raw(this).toCorner(corner, opts.buff ?? MED_LARGE_BUFF);
    return this;
  }
  toEdge(edge: Point = LEFT, opts: { buff?: number | null | undefined } = {}): this {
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
  replace(
    mobject: Mobject,
    opts: { dimToMatch?: number | null | undefined; stretch?: boolean | null | undefined } = {},
  ): this {
    raw(this).replace(raw(mobject), opts.dimToMatch ?? 0, opts.stretch ?? false);
    return this;
  }
  /** `replace(mobject)`, then a margin of `buff` along `dimToMatch` (Manim `surround`). */
  surround(
    mobject: Mobject,
    opts: {
      dimToMatch?: number | null | undefined;
      stretch?: boolean | null | undefined;
      buff?: number | null | undefined;
    } = {},
  ): this {
    const { dimToMatch: dimToMatchValue = 0, stretch: stretchValue = false, buff: buffValue = MED_SMALL_BUFF } = opts;
    const dimToMatch = dimToMatchValue ?? 0;
    const stretch = stretchValue ?? false;
    const buff = buffValue ?? MED_SMALL_BUFF;
    this.replace(mobject, { dimToMatch, stretch });
    const length = mobject.lengthOverDim(dimToMatch);
    return length === 0 ? this : this.scale((length + buff) / length);
  }
  /** Scales so that the size along `dim` is that of `mobject` (Manim `match_dim_size`). */
  matchDimSize(
    mobject: Mobject,
    dim: number,
    opts: AboutOptions & { stretch?: boolean | null | undefined } = {},
  ): this {
    return this.rescaleToFit(mobject.lengthOverDim(dim), dim, opts);
  }
  /** Scales to the width of `mobject` (Manim `match_width`). */
  matchWidth(mobject: Mobject, opts: AboutOptions & { stretch?: boolean | null | undefined } = {}): this {
    return this.matchDimSize(mobject, 0, opts);
  }
  /** Scales to the height of `mobject` (Manim `match_height`). */
  matchHeight(mobject: Mobject, opts: AboutOptions & { stretch?: boolean | null | undefined } = {}): this {
    return this.matchDimSize(mobject, 1, opts);
  }
  /** Moves along `dim` to the coordinate of `mobject`'s critical point `direction` (Manim
   * `match_coord`). */
  matchCoord(mobject: Mobject, dim: number, direction: Point = ORIGIN): this {
    return this.setCoord(mobject.getCoord(dim, direction), dim, direction);
  }
  /** Moves along x to the x of `mobject` (Manim `match_x`). */
  matchX(mobject: Mobject, direction: Point = ORIGIN): this {
    return this.matchCoord(mobject, 0, direction);
  }
  /** Moves along y to the y of `mobject` (Manim `match_y`). */
  matchY(mobject: Mobject, direction: Point = ORIGIN): this {
    return this.matchCoord(mobject, 1, direction);
  }
  /** Scales, turns and moves the whole family about `getStart()` so that `getStart()` and
   * `getEnd()` go to `start` and `end` (Manim `put_start_and_end_on`). With no length it only
   * moves. */
  putStartAndEndOn(start: Point, end: Point): this {
    const [s0, e0] = this.getStartAndEnd();
    const [v0, v1] = [sub(e0, s0), sub(end, start)];
    if (v0[0] === 0 && v0[1] === 0) return this.shift(sub(start, s0));
    return this.scale(norm(v1) / norm(v0), { aboutPoint: s0 })
      .rotate(angleOfVector(v1) - angleOfVector(v0), { aboutPoint: s0 })
      .shift(sub(start, s0));
  }
  /** Puts each submobject next to the one before it in `direction`. `center` (true) then
   * moves the group to the origin; `alignedEdge` lines up the edges of the submobjects. */
  arrange(
    direction: Point = RIGHT,
    opts: {
      buff?: number | null | undefined;
      center?: boolean | null | undefined;
      alignedEdge?: Point | null | undefined;
    } = {},
  ): this {
    const {
      buff: buffValue = MED_SMALL_BUFF,
      center: centerValue = true,
      alignedEdge: alignedEdgeValue = ORIGIN,
    } = opts;
    const buff = buffValue ?? MED_SMALL_BUFF;
    const center = centerValue ?? true;
    const alignedEdge = alignedEdgeValue ?? ORIGIN;
    raw(this).arrange(direction, buff, center, alignedEdge);
    return this;
  }
  /** Puts the submobjects in a grid and keeps the center of the group (Manim
   * `arrange_in_grid`). With no `rows` and `cols`, the grid is about square; with one of them,
   * the other fits all the submobjects. */
  arrangeInGrid(opts: GridOptions = {}): this {
    const {
      buff: buffValue = MED_SMALL_BUFF,
      cellAlignment: cellAlignmentValue = ORIGIN,
      rowAlignments,
      colAlignments,
      flowOrder: flowOrderValue = "rd",
    } = opts;
    const buff = buffValue ?? MED_SMALL_BUFF;
    const cellAlignment = cellAlignmentValue ?? ORIGIN;
    const flowOrder = flowOrderValue ?? "rd";
    const mobs: (Mobject | undefined | null)[] = this.submobjects;
    const start = this.getCenter();
    let cols = gridSize(opts.cols, colAlignments, opts.colWidths);
    let rows = gridSize(opts.rows, rowAlignments, opts.rowHeights);
    if (rows == null && cols == null) cols = Math.ceil(Math.sqrt(mobs.length));
    if (rows == null) rows = Math.ceil(mobs.length / (cols ?? 1));
    if (cols == null) cols = Math.ceil(mobs.length / rows);
    const [r, c] = [rows, cols];
    if (r * c < mobs.length) {
      return wrong(
        "arrangeInGrid",
        `${String(r)} rows and ${String(c)} columns have too few cells for ${String(mobs.length)} submobjects`,
      );
    }
    const [buffX, buffY] = typeof buff === "number" ? [buff, buff] : buff;
    const alignments = (
      a: string | undefined | null,
      n: number,
      map: Record<string, Point>,
      name: string,
      keep: Point,
    ): Point[] => {
      if (a == null) return Array.from({ length: n }, () => [cellAlignment[0] * keep[0], cellAlignment[1] * keep[1]]);
      if (a.length !== n)
        wrong("arrangeInGrid", `${name}Alignments has ${String(a.length)} characters for ${String(n)} ${name}s`);
      return a
        .split("")
        .map(
          (ch) => map[ch] ?? wrong("arrangeInGrid", `${name}Alignments has an unknown character ${JSON.stringify(ch)}`),
        );
    };
    const rowAlign = alignments(rowAlignments, r, { u: UP, c: ORIGIN, d: DOWN }, "row", RIGHT).toReversed();
    const colAlign = alignments(colAlignments, c, { l: LEFT, c: ORIGIN, r: RIGHT }, "col", UP);
    const index: Record<string, (i: number, j: number) => number> = {
      dr: (i, j) => r - i - 1 + j * r,
      dl: (i, j) => r - i - 1 + (c - j - 1) * r,
      ur: (i, j) => i + j * r,
      ul: (i, j) => i + (c - j - 1) * r,
      rd: (i, j) => (r - i - 1) * c + j,
      ld: (i, j) => (r - i - 1) * c + (c - j - 1),
      ru: (i, j) => i * c + j,
      lu: (i, j) => i * c + (c - j - 1),
    };
    const at =
      index[flowOrder] ??
      wrong("arrangeInGrid", `flowOrder must be rd, dr, ld, dl, ru, ur, lu or ul; got ${flowOrder}`);
    const grid = Array.from({ length: r }, (_r, i) => Array.from({ length: c }, (_c, j) => mobs[at(i, j)]));
    const measuredHeights = grid.map((cells) => Math.max(0, ...cells.map((m) => m?.height ?? 0)));
    const measuredWidths = Array.from({ length: c }, (_c, j) =>
      Math.max(0, ...grid.map((cells) => cells[j]?.width ?? 0)),
    );
    const sizes = (
      given: readonly (number | undefined | null)[] | undefined | null,
      n: number,
      measured: number[],
      name: string,
    ): number[] => {
      const list = given == null || given.length === 0 ? Array.from({ length: n }, () => undefined) : [...given];
      if (list.length !== n) wrong("arrangeInGrid", `${name} has ${String(list.length)} values for ${String(n)}`);
      return list.map((v, k) => v ?? measured[k] ?? 0);
    };
    const heights = sizes(
      opts.rowHeights == null ? undefined : opts.rowHeights.toReversed(),
      r,
      measuredHeights,
      "rowHeights",
    );
    const widths = sizes(opts.colWidths, c, measuredWidths, "colWidths");
    let y = 0;
    for (let i = 0; i < r; i++) {
      let x = 0;
      for (let j = 0; j < c; j++) {
        const mob = grid[i]?.[j];
        const w = widths[j] ?? 0;
        const h = heights[i] ?? 0;
        if (mob != null) {
          const align = add(rowAlign[i] ?? ORIGIN, colAlign[j] ?? ORIGIN);
          const cell: Point = [x + ((align[0] + 1) * w) / 2, y + ((align[1] + 1) * h) / 2];
          mob.moveTo(cell, { alignedEdge: align });
        }
        x += w + buffX;
      }
      y += (heights[i] ?? 0) + buffY;
    }
    return this.moveTo(start);
  }
  /** Sorts the children by `pointToNumFunc` of their centers, or by `submobFunc` (Manim `sort`). */
  sort(
    pointToNumFunc: (p: Point) => number = (p) => p[0],
    opts: { submobFunc?: ((m: Mobject) => number) | null | undefined } = {},
  ): this {
    const key = opts.submobFunc ?? ((m: Mobject) => pointToNumFunc(m.getCenter()));
    const keyed = this.submobjects.map((m) => ({ m, k: key(m) }));
    keyed.sort((a, b) => a.k - b.k);
    setSubmobjects(
      this,
      keyed.map((e) => e.m),
    );
    return this;
  }
  /** Puts the children in a random order, the same in each run (Manim `shuffle`). */
  shuffle(opts: { recursive?: boolean | null | undefined } = {}): this {
    if (opts.recursive === true) for (const c of this.submobjects) c.shuffle({ recursive: true });
    const list = this.submobjects;
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [list[i], list[j]] = [list[j] ?? this, list[i] ?? this];
    }
    setSubmobjects(this, list);
    return this;
  }
  /** Reverses the order of the children (Manim `invert`). */
  invert(opts: { recursive?: boolean | null | undefined } = {}): this {
    if (opts.recursive === true) for (const c of this.submobjects) c.invert({ recursive: true });
    setSubmobjects(this, this.submobjects.toReversed());
    return this;
  }
  /** `arrange` (Manim's older name `arrange_submobjects`). */
  arrangeSubmobjects(...args: Parameters<Mobject["arrange"]>): this {
    return this.arrange(...args);
  }
  /** `sort` (Manim's older name `sort_submobjects`). */
  sortSubmobjects(...args: Parameters<Mobject["sort"]>): this {
    return this.sort(...args);
  }
  /** `shuffle` (Manim's older name `shuffle_submobjects`). */
  shuffleSubmobjects(...args: Parameters<Mobject["shuffle"]>): this {
    return this.shuffle(...args);
  }

  // style
  /** `setFill(color, { opacity })`; `setFill({ opacity })` keeps the colour. */
  setFill(
    color?: Color | { opacity?: number | null | undefined; family?: boolean | null | undefined } | null | undefined,
    opts: { opacity?: number | null | undefined; family?: boolean | null | undefined } = {},
  ): this {
    const c = typeof color === "string" ? color : undefined;
    const o = typeof color === "object" && color != null ? color : opts;
    raw(this).setFill(c, o.opacity == null ? undefined : o.opacity, o.family ?? true);
    return this;
  }
  /** `setStroke(color, { width, opacity })`; `setStroke({ width })` keeps the colour. */
  setStroke(
    color?:
      | Color
      | { width?: number | null | undefined; opacity?: number | null | undefined; family?: boolean | null | undefined }
      | null
      | undefined,
    opts: {
      width?: number | null | undefined;
      opacity?: number | null | undefined;
      family?: boolean | null | undefined;
    } = {},
  ): this {
    const c = typeof color === "string" ? color : undefined;
    const o = typeof color === "object" && color != null ? color : opts;
    raw(this).setStroke(
      c,
      o.width == null ? undefined : o.width,
      o.opacity == null ? undefined : o.opacity,
      o.family ?? true,
    );
    return this;
  }
  /** Sets the fill and stroke colour of the family, or of this node only with `family: false`.
   * `alpha` has no effect, as in Manim. */
  setColor(
    color: Color = PURE_YELLOW,
    opts: { alpha?: number | null | undefined; family?: boolean | null | undefined } = {},
  ): this {
    raw(this).setColor(color, opts.family ?? true);
    return this;
  }
  /** Sets both opacities of the family, or of this node only (Manim `set_opacity`). */
  setOpacity(opacity: number, opts: { family?: boolean | null | undefined } = {}): this {
    raw(this).setOpacity(opacity, opts.family ?? true);
    return this;
  }
  /** Multiplies both opacities by `1 - darkness`, of the family or of this node only. */
  fade(darkness = 0.5, opts: { family?: boolean | null | undefined } = {}): this {
    raw(this).fade(darkness, opts.family ?? true);
    return this;
  }
  /** Mixes the colour of each member with points `alpha` of the way to `color` (Manim
   * `fade_to`). */
  fadeTo(color: Color, alpha: number, opts: { family?: boolean | null | undefined } = {}): this {
    if (this.hasPoints()) this.setColor(mixColor(this.getColor(), color, alpha), { family: false });
    if (opts.family ?? true) for (const c of this.submobjects) c.fadeTo(color, alpha);
    return this;
  }
  /** The stroke colour, or the fill colour when there is no stroke (Manim `get_color`). */
  getColor(): Color {
    return this.getStrokeWidth() === 0 || this.getStrokeOpacity() === 0 ? this.getFillColor() : this.getStrokeColor();
  }
  /** Gives the family the colour that `getColor` gives (Manim `to_original_color`). */
  toOriginalColor(): this {
    return this.setColor(this.getColor());
  }
  /** Takes the colour of `mobject` (Manim `match_color`). */
  matchColor(mobject: Mobject): this {
    return this.setColor(mobject.getColor());
  }
  /** Colours the members with points along the colours, in order (Manim
   * `set_color_by_gradient`). */
  setColorByGradient(...colors: Color[]): this {
    return this.setSubmobjectColorsByGradient(...colors);
  }
  /** Colours the members with points along the colours, in order (Manim
   * `set_submobject_colors_by_gradient`). */
  setSubmobjectColorsByGradient(...colors: Color[]): this {
    if (colors.length === 0) return wrong("setColorByGradient", "give at least one colour");
    if (colors.length === 1) return this.setColor(colors[0]);
    const mobs = this.familyMembersWithPoints();
    const list = colorsAlong(colors, mobs.length);
    mobs.forEach((m, i) => m.setColor(list[i], { family: false }));
    return this;
  }
  /** Colours the members with points by the distance of their centers from `center` (the
   * center by default): `innerColor` at the center, `outerColor` from `radius` (Manim
   * `set_colors_by_radial_gradient`). */
  setColorsByRadialGradient(opts: RadialGradientOptions = {}): this {
    return this.setSubmobjectColorsByRadialGradient(opts);
  }
  /** As `setColorsByRadialGradient` (Manim `set_submobject_colors_by_radial_gradient`). */
  setSubmobjectColorsByRadialGradient(opts: RadialGradientOptions = {}): this {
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
    for (const m of this.familyMembersWithPoints()) {
      const t = Math.min(norm(sub(m.getCenter(), center)) / radius, 1);
      m.setColor(mixColor(innerColor, outerColor, t), { family: false });
    }
    return this;
  }
  /** Adds a `BackgroundRectangle` as the first child (Manim `add_background_rectangle`). */
  addBackgroundRectangle(opts: BackgroundRectangleOptions = {}): this {
    const { color: colorValue = BLACK, opacity: opacityValue = 0.75, buff: buffValue = 0 } = opts;
    const color = colorValue ?? BLACK;
    const opacity = opacityValue ?? 0.75;
    const buff = buffValue ?? 0;
    // m.BackgroundRectangle(this, { color, fillOpacity: opacity, buff }); geometry.ts imports this file.
    const rect = styled(wrap(engine.backgroundRectangle(raw(this), color, opacity, buff)), {
      strokeWidth: 0,
      strokeOpacity: 0,
    });
    return this.addToBack(rect);
  }
  /** Adds a background rectangle to each child (Manim
   * `add_background_rectangle_to_submobjects`). */
  addBackgroundRectangleToSubmobjects(opts: BackgroundRectangleOptions = {}): this {
    for (const c of this.submobjects) c.addBackgroundRectangle(opts);
    return this;
  }
  /** Adds a background rectangle to each member with points (Manim
   * `add_background_rectangle_to_family_members_with_points`). */
  addBackgroundRectangleToFamilyMembersWithPoints(opts: BackgroundRectangleOptions = {}): this {
    for (const m of this.familyMembersWithPoints()) m.addBackgroundRectangle(opts);
    return this;
  }
  /** The own style becomes the mix of the styles of `mobject1` and `mobject2` at `alpha`
   * (Manim `interpolate_color`). */
  interpolateColor(mobject1: Mobject, mobject2: Mobject, alpha: number): this {
    const mix = (a: number, b: number): number => a + (b - a) * alpha;
    raw(this).setFill(
      mixColor(mobject1.getFillColor(), mobject2.getFillColor(), alpha),
      mix(mobject1.getFillOpacity(), mobject2.getFillOpacity()),
      false,
    );
    raw(this).setStroke(
      mixColor(mobject1.getStrokeColor(), mobject2.getStrokeColor(), alpha),
      mix(mobject1.getStrokeWidth(), mobject2.getStrokeWidth()),
      mix(mobject1.getStrokeOpacity(), mobject2.getStrokeOpacity()),
      false,
    );
    return this;
  }
  /** The own points become `pathFunc` of the points of `mobject1` and `mobject2` at `alpha`
   * (a straight line by default), and the own style their mix (Manim `interpolate`). Both must
   * have the same number of points: call `alignData` first. */
  interpolate(
    mobject1: Mobject,
    mobject2: Mobject,
    alpha: number,
    pathFunc: (start: Point[], end: Point[], alpha: number) => Point[] = (a, b, t) =>
      a.map((p, i) => lerp(p, b[i] ?? p, t)),
  ): this {
    const [a, b] = [mobject1.getPoints(), mobject2.getPoints()];
    if (a.length !== b.length) {
      wrong(
        "interpolate",
        `the mobjects have ${String(a.length)} and ${String(b.length)} points`,
        "call mobject1.alignData(mobject2) first",
      );
    }
    this.setPoints(pathFunc(a, b, alpha));
    return this.interpolateColor(mobject1, mobject2, alpha);
  }
  /** Makes this family and `mobject`'s family the same shape, with the same number of points
   * in each member, for `interpolate` (Manim `align_data`). */
  alignData(mobject: Mobject, opts: { skipPointAlignment?: boolean | null | undefined } = {}): this {
    this.nullPointAlign(mobject);
    this.alignSubmobjects(mobject);
    if (opts.skipPointAlignment !== true) this.alignPoints(mobject);
    const theirs = mobject.submobjects;
    this.submobjects.forEach((m, i) => {
      const other = theirs[i];
      if (other != null) m.alignData(other, opts);
    });
    return this;
  }
  /** An invisible mobject with one point at `center` (the center by default) (Manim
   * `get_point_mobject`). */
  getPointMobject(center?: Point | null | undefined): Mobject {
    return pointMobject(center ?? this.getCenter());
  }
  /** Gives both own paths the same number of curves, subpath by subpath (Manim
   * `align_points`). */
  alignPoints(mobject: Mobject): this {
    if (this.getNumPoints() === mobject.getNumPoints()) return this;
    for (const m of [this, mobject]) if (m.hasNoPoints()) m.setPoints(pointMobject(m.getCenter()).getPoints());
    const [s1, s2] = [subpathsOf(this.getPoints()), subpathsOf(mobject.getPoints())];
    const [p1, p2]: [Point[], Point[]] = [[], []];
    for (let n = 0; n < Math.max(s1.length, s2.length); n++) {
      const [a, b] = [nthSubpath(s1, n), nthSubpath(s2, n)];
      p1.push(...insertCurves(Math.max(0, (b.length - a.length) / 4), a));
      p2.push(...insertCurves(Math.max(0, (a.length - b.length) / 4), b));
    }
    this.setPoints(p1);
    mobject.setPoints(p2);
    return this;
  }
  /** Adds curves to the own path until it has as many points as `largerMobject` (Manim
   * `align_points_with_larger`). */
  alignPointsWithLarger(largerMobject: Mobject): this {
    const n = (largerMobject.getNumPoints() - this.getNumPoints()) / 4;
    return n > 0 ? this.setPoints(insertCurves(n, this.getPoints())) : this;
  }
  /** Gives both mobjects the same number of children, with faded copies (Manim
   * `align_submobjects`). */
  alignSubmobjects(mobject: Mobject): this {
    const [n1, n2] = [this.submobjects.length, mobject.submobjects.length];
    this.addNMoreSubmobjects(Math.max(0, n2 - n1));
    mobject.addNMoreSubmobjects(Math.max(0, n1 - n2));
    return this;
  }
  /** When one of the two has no own points and the other has, the other moves its own path
   * into a child (Manim `null_point_align`). */
  nullPointAlign(mobject: Mobject): this {
    for (const [a, b] of [
      [this, mobject],
      [mobject, this],
    ] as const) {
      if (a.hasNoPoints() && b.hasPoints()) b.pushSelfIntoSubmobjects();
    }
    return this;
  }
  /** Moves the own path into a new first child (Manim `push_self_into_submobjects`). */
  pushSelfIntoSubmobjects(): this {
    const copy = this.copy();
    setSubmobjects(copy, []);
    this.resetPoints();
    return this.add(copy);
  }
  /** Adds `n` children: faded copies of the children, spread evenly (Manim
   * `add_n_more_submobjects`). */
  addNMoreSubmobjects(n: number): this {
    if (n === 0) return this;
    const current = this.submobjects;
    if (current.length === 0) {
      return this.add(...Array.from({ length: n }, () => this.getPointMobject()));
    }
    const target = current.length + n;
    const counts = current.map(() => 0);
    for (let i = 0; i < target; i++) {
      const k = Math.floor((i * current.length) / target);
      counts[k] = (counts[k] ?? 0) + 1;
    }
    const list = current.flatMap((m, i) => [
      m,
      ...Array.from({ length: Math.max(0, (counts[i] ?? 1) - 1) }, () => this.repeatSubmobject(m).fade(1)),
    ]);
    for (const c of raw(this).children()) raw(this).remove(c);
    for (const c of list) raw(this).add(raw(c));
    return this;
  }
  /** A copy of `submob` (Manim `repeat_submobject`). */
  repeatSubmobject(submob: Mobject): Mobject {
    return submob.copy();
  }
  /** Removes the own points (Manim `reset_points`). */
  resetPoints(): this {
    return this.setPoints([]);
  }
  /** Runs `func` on each member with points (Manim `apply_to_family`). */
  applyToFamily(func: (m: Mobject) => void): this {
    for (const m of this.familyMembersWithPoints()) func(m);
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
  /** Becomes a copy of `mobject`: points, styles, children, kind and flags. `matchHeight`,
   * `matchWidth` and `stretch` first fit the copy to this size, and `matchCenter` moves it
   * here (Manim `become`). */
  become(
    mobject: Mobject,
    opts: {
      matchHeight?: boolean | null | undefined;
      matchWidth?: boolean | null | undefined;
      matchCenter?: boolean | null | undefined;
      stretch?: boolean | null | undefined;
    } = {},
  ): this {
    const {
      matchHeight: matchHeightValue = false,
      matchWidth: matchWidthValue = false,
      matchCenter: matchCenterValue = false,
      stretch: stretchValue = false,
    } = opts;
    const matchHeight = matchHeightValue ?? false;
    const matchWidth = matchWidthValue ?? false;
    const matchCenter = matchCenterValue ?? false;
    const stretch = stretchValue ?? false;
    let source = mobject;
    if (stretch || matchHeight || matchWidth || matchCenter) {
      source = mobject.copy();
      if (stretch) source.stretchToFitHeight(this.height).stretchToFitWidth(this.width);
      else {
        if (matchHeight) source.matchHeight(this);
        if (matchWidth) source.matchWidth(this);
      }
      if (matchCenter) source.moveTo(this.getCenter());
    }
    raw(this).becomeCopyOf(raw(source));
    return this;
  }
  /** Keeps a copy as `target` and returns it (Manim `generate_target`). Change the target,
   * then play `m.MoveToTarget(mob)`. A copy is always deep, so `useDeepcopy` has no effect. */
  // oxlint-disable-next-line no-unused-vars -- Manim's parameter: a copy is always deep
  generateTarget(useDeepcopy = false): Mobject {
    return wrap(raw(this).generateTarget());
  }
  /** The target of `generateTarget` (Manim `target`). Reading it without a target is an error. */
  get target(): Mobject {
    const t = raw(this).target();
    if (t == null) {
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
    return [...raw(this).getPoints(), ...(pendingOf.get(this) ?? [])];
  }
  /** Sets the own path from control points, four for each curve, as `getPoints` gives
   * them (Manim `set_points`). One point is a path of that point alone (Manim's
   * `VectorizedPoint`). Points after the last whole curve start a path that is not drawn
   * until a curve ends it. The style stays. */
  setPoints(points: readonly Point[]): this {
    const whole = points.length === 1 ? 1 : points.length - (points.length % 4);
    raw(this).setPoints(points.slice(0, whole));
    if (whole === points.length) pendingOf.delete(this);
    else pendingOf.set(this, points.slice(whole));
    return this;
  }
  /** Sets the own path to a smooth curve through `points` (Manim `set_points_smoothly`).
   * The style stays. The Rust engine owns the spline. */
  setPointsSmoothly(points: readonly Point[]): this {
    raw(this).setPointsSmoothly([...points]);
    pendingOf.delete(this);
    return this;
  }

  // VMobject: the path
  /** The number of points of a curve: 4 (Manim `n_points_per_curve`). */
  get nPointsPerCurve(): number {
    return 4;
  }
  /** Removes the own points (Manim `clear_points`). */
  clearPoints(): this {
    return this.setPoints([]);
  }
  /** Adds points after the own points (Manim `append_points`). */
  appendPoints(newPoints: readonly Point[]): this {
    return this.setPoints([...this.getPoints(), ...newPoints]);
  }
  /** Gives the own points `newLength` points: cut, or repeated from the start (Manim
   * `resize_points`). */
  resizePoints(
    newLength: number,
    resizeFunc: (points: Point[], length: number) => Point[] = (ps, n) =>
      ps.length === 0 ? [] : Array.from({ length: n }, (_v, i) => ps[i % ps.length] ?? ORIGIN),
  ): this {
    const own = this.getPoints();
    return own.length === newLength ? this : this.setPoints(resizeFunc(own, newLength));
  }
  /** Sets the own curves from four lists: start anchors, first handles, second handles and end
   * anchors (Manim `set_anchors_and_handles`). */
  setAnchorsAndHandles(
    anchors1: readonly Point[],
    handles1: readonly Point[],
    handles2: readonly Point[],
    anchors2: readonly Point[],
  ): this {
    const n = anchors1.length;
    if (handles1.length !== n || handles2.length !== n || anchors2.length !== n) {
      wrong("setAnchorsAndHandles", "the four lists must have the same length");
    }
    return this.setPoints(anchors1.flatMap((a, i) => [a, handles1[i] ?? a, handles2[i] ?? a, anchors2[i] ?? a]));
  }
  /** Starts a new subpath at `point` (Manim `start_new_path`). */
  startNewPath(point: Point): this {
    const own = this.getPoints();
    const rest = own.length % 4;
    if (rest === 0) return this.setPoints([...own, point]);
    // Close the open curve with its start anchor, as Manim does.
    const last = curvesOf(own).at(-1)?.[0] ?? own[own.length - rest] ?? point;
    return this.setPoints([...own, ...Array.from({ length: 4 - rest }, () => last), point]);
  }
  /** Adds one curve (Manim `add_cubic_bezier_curve`). */
  addCubicBezierCurve(anchor1: Point, handle1: Point, handle2: Point, anchor2: Point): this {
    return this.appendPoints([anchor1, handle1, handle2, anchor2]);
  }
  /** Adds curves, each `[anchor, handle, handle, anchor]` (Manim `add_cubic_bezier_curves`). */
  addCubicBezierCurves(curves: readonly (readonly Point[])[]): this {
    return this.appendPoints(curves.flat());
  }
  /** Adds a curve from the last point (Manim `add_cubic_bezier_curve_to`). A path with no
   * points is an error: call `startNewPath` first. */
  addCubicBezierCurveTo(handle1: Point, handle2: Point, anchor: Point): this {
    if (!this.hasPoints()) {
      return wrong("addCubicBezierCurveTo", "the Mobject has no points", "call startNewPath(point) first");
    }
    if (this.hasNewPathStarted()) return this.appendPoints([handle1, handle2, anchor]);
    return this.appendPoints([this.getLastPoint(), handle1, handle2, anchor]);
  }
  /** Adds a quadratic curve from the last point, as a cubic (Manim
   * `add_quadratic_bezier_curve_to`). */
  addQuadraticBezierCurveTo(handle: Point, anchor: Point): this {
    const last = this.getLastPoint();
    return this.addCubicBezierCurveTo(
      add(mul(handle, 2 / 3), mul(last, 1 / 3)),
      add(mul(handle, 2 / 3), mul(anchor, 1 / 3)),
      anchor,
    );
  }
  /** Adds a straight line from the last point (Manim `add_line_to`). */
  addLineTo(point: Point): this {
    const last = this.getLastPoint();
    return this.addCubicBezierCurveTo(lerp(last, point, 1 / 3), lerp(last, point, 2 / 3), point);
  }
  /** Adds a curve that goes on smoothly from the last curve: `addSmoothCurveTo(anchor)` or
   * `addSmoothCurveTo(handle2, anchor)` (Manim `add_smooth_curve_to`). */
  addSmoothCurveTo(...points: Point[]): this {
    if (points.length !== 1 && points.length !== 2) {
      return wrong("addSmoothCurveTo", `give 1 or 2 points; got ${String(points.length)}`);
    }
    const anchor = points.at(-1) ?? ORIGIN;
    if (this.hasNewPathStarted()) return this.addLineTo(anchor);
    const own = this.getPoints();
    const [lastH2, lastA2] = [own.at(-2), own.at(-1)];
    if (lastH2 == null || lastA2 == null) {
      return wrong("addSmoothCurveTo", "the Mobject has no points", "call startNewPath(point) first");
    }
    const tangent = sub(lastA2, lastH2);
    const handle1 = add(lastA2, tangent);
    let handle2 = points.length === 2 ? points[0] : undefined;
    if (handle2 == null) {
      // A half turn of the tangent about the line to the anchor: its mirror image.
      const to = sub(anchor, lastA2);
      const n = norm(to);
      const u: Point = n === 0 ? [1, 0] : mul(to, 1 / n);
      const along = tangent[0] * u[0] + tangent[1] * u[1];
      const mirrored = sub(mul(u, 2 * along), tangent);
      handle2 = sub(anchor, mirrored);
    }
    return this.appendPoints([lastA2, handle1, handle2, anchor]);
  }
  /** True when the last point starts a path that has no curve yet (Manim
   * `has_new_path_started`). */
  hasNewPathStarted(): boolean {
    return this.getPoints().length % 4 === 1;
  }
  /** The last own point (Manim `get_last_point`). */
  getLastPoint(): Point {
    return this.getPoints().at(-1) ?? wrong("getLastPoint", "the Mobject has no points");
  }
  /** Adds a line back to the start of the last subpath, if the path is not closed (Manim
   * `close_path`). */
  closePath(): this {
    const own = this.getPoints();
    const first = own[0];
    const last = own.at(-1);
    if (first != null && last != null && this.considerPointsEquals(first, last)) return this;
    const start = this.getSubpaths().at(-1)?.[0];
    return start == null ? this : this.addLineTo(start);
  }
  /** Adds straight lines from the last point through `points` (Manim
   * `add_points_as_corners`). */
  addPointsAsCorners(points: readonly Point[]): this {
    if (points.length === 0) return this;
    let own = this.getPoints();
    const start =
      own.at(-1) ?? wrong("addPointsAsCorners", "the Mobject has no points", "call startNewPath(point) first");
    if (own.length % 4 === 1) own = own.slice(0, -1);
    const corners = [start, ...points];
    const added = points.flatMap((end, i) => {
      const from = corners[i] ?? start;
      return [from, lerp(from, end, 1 / 3), lerp(from, end, 2 / 3), end];
    });
    return this.setPoints([...own, ...added]);
  }
  /** The own path becomes straight lines through `points` (Manim `set_points_as_corners`). */
  setPointsAsCorners(points: readonly Point[]): this {
    const a = points.slice(0, -1);
    const b = points.slice(1);
    return this.setAnchorsAndHandles(
      a,
      a.map((p, i) => lerp(p, b[i] ?? p, 1 / 3)),
      a.map((p, i) => lerp(p, b[i] ?? p, 2 / 3)),
      b,
    );
  }
  /** Moves the handles of each member with points: `"smooth"` makes each subpath a smooth
   * curve through its anchors, `"jagged"` makes straight lines (Manim `change_anchor_mode`). */
  changeAnchorMode(mode: "jagged" | "smooth"): this {
    for (const m of this.familyMembersWithPoints()) {
      const out: Point[] = [];
      for (const subpath of m.getSubpaths()) {
        const curves = curvesOf(subpath);
        const anchors = [...curves.map((c) => c[0] ?? ORIGIN), subpath.at(-1) ?? ORIGIN];
        const [h1, h2] =
          mode === "smooth"
            ? getSmoothCubicBezierHandlePoints(anchors)
            : [
                anchors.slice(0, -1).map((p, i) => lerp(p, anchors[i + 1] ?? p, 1 / 3)),
                anchors.slice(0, -1).map((p, i) => lerp(p, anchors[i + 1] ?? p, 2 / 3)),
              ];
        curves.forEach((c, i) => {
          out.push(c[0] ?? ORIGIN, h1[i] ?? ORIGIN, h2[i] ?? ORIGIN, c[3] ?? ORIGIN);
        });
      }
      m.setPoints(out);
    }
    return this;
  }
  /** `changeAnchorMode("smooth")` (Manim `make_smooth`). */
  makeSmooth(): this {
    return this.changeAnchorMode("smooth");
  }
  /** `changeAnchorMode("jagged")` (Manim `make_jagged`). */
  makeJagged(): this {
    return this.changeAnchorMode("jagged");
  }
  /** Adds a subpath of whole curves (Manim `add_subpath`). */
  addSubpath(points: readonly Point[]): this {
    if (points.length % 4 !== 0) {
      wrong("addSubpath", `points must have four points for each curve; got ${String(points.length)}`);
    }
    return this.appendPoints(points);
  }
  /** Adds the own points of `vectorizedMobject` (Manim `append_vectorized_mobject`). */
  appendVectorizedMobject(vectorizedMobject: Mobject): this {
    if (this.hasNewPathStarted()) this.setPoints(this.getPoints().slice(0, -1));
    return this.appendPoints(vectorizedMobject.getPoints());
  }
  /** Moves each handle `factor` of the way from its anchor (Manim
   * `scale_handle_to_anchor_distances`). */
  scaleHandleToAnchorDistances(factor: number): this {
    for (const m of this.familyMembersWithPoints()) {
      if (m.getPoints().length < 4) continue;
      const [a1, h1, h2, a2] = m.getAnchorsAndHandles();
      m.setAnchorsAndHandles(
        a1,
        a1.map((a, i) => add(a, mul(sub(h1[i] ?? a, a), factor))),
        a2.map((a, i) => add(a, mul(sub(h2[i] ?? a, a), factor))),
        a2,
      );
    }
    return this;
  }
  /** True when the points are equal up to `toleranceForPointEquality` (Manim
   * `consider_points_equals`). */
  considerPointsEquals(p0: Point, p1: Point): boolean {
    const atol = this.toleranceForPointEquality;
    return [0, 1].every((k) => Math.abs((p0[k] ?? 0) - (p1[k] ?? 0)) <= atol + 1e-5 * Math.abs(p1[k] ?? 0));
  }
  /** `considerPointsEquals` (Manim `consider_points_equals_2d`: points have two numbers here). */
  considerPointsEquals2d(p0: Point, p1: Point): boolean {
    return this.considerPointsEquals(p0, p1);
  }
  /** The curves of `points`, four points each (Manim `get_cubic_bezier_tuples_from_points`). */
  getCubicBezierTuplesFromPoints(points: readonly Point[]): Point[][] {
    return curvesOf(points);
  }
  /** As `getCubicBezierTuplesFromPoints` (Manim `gen_cubic_bezier_tuples_from_points`). */
  genCubicBezierTuplesFromPoints(points: readonly Point[]): Point[][] {
    return curvesOf(points);
  }
  /** The subpaths of `points`: a curve that does not start where the last one ended starts a
   * new subpath (Manim `get_subpaths_from_points`). */
  getSubpathsFromPoints(points: readonly Point[]): Point[][] {
    return this.getSubpathSplitIndicesFromPoints(points).map(([a, b]) => points.slice(a, b));
  }
  /** As `getSubpathsFromPoints` (Manim `gen_subpaths_from_points_2d`). */
  genSubpathsFromPoints2d(points: readonly Point[]): Point[][] {
    return this.getSubpathsFromPoints(points);
  }
  /** `[start, end)` point indices of each subpath of `points` (Manim
   * `get_subpath_split_indices_from_points`). `nDims` has no effect: points have two numbers. */
  // oxlint-disable-next-line no-unused-vars -- Manim's parameter: points have two numbers
  getSubpathSplitIndicesFromPoints(points: readonly Point[], nDims = 2): [number, number][] {
    const out: [number, number][] = [];
    const curves = Math.floor(points.length / 4);
    for (let i = 0; i < curves; i++) {
      const start = points[4 * i] ?? ORIGIN;
      const previous = out.at(-1);
      const end = points[4 * i - 1];
      if (previous != null && end != null && this.considerPointsEquals(end, start)) {
        previous[1] = 4 * i + 4;
      } else out.push([4 * i, 4 * i + 4]);
    }
    return out;
  }
  /** The subpaths of the own points (Manim `get_subpaths`). */
  getSubpaths(): Point[][] {
    return this.getSubpathsFromPoints(this.getPoints());
  }
  /** The four points of curve `n` (Manim `get_nth_curve_points`). */
  getNthCurvePoints(n: number): Point[] {
    const c = curvesOf(this.getPoints())[n];
    return c ?? wrong("getNthCurvePoints", `the Mobject has no curve ${String(n)}`);
  }
  /** Curve `n` as a function of `t` from 0 to 1 (Manim `get_nth_curve_function`). */
  getNthCurveFunction(n: number): (t: number) => Point {
    const c = this.getNthCurvePoints(n);
    return (t) => bezierAt(c, t);
  }
  /** The lengths of the `samplePoints - 1` straight pieces of curve `n` (default 10 samples)
   * (Manim `get_nth_curve_length_pieces`). */
  getNthCurveLengthPieces(n: number, samplePoints = 10): number[] {
    const f = this.getNthCurveFunction(n);
    const ps = Array.from({ length: samplePoints }, (_v, i) => f(samplePoints === 1 ? 0 : i / (samplePoints - 1)));
    return ps.slice(1).map((p, i) => norm(sub(p, ps[i] ?? p)));
  }
  /** The length of curve `n` (Manim `get_nth_curve_length`). */
  getNthCurveLength(n: number, samplePoints = 10): number {
    return this.getNthCurveLengthPieces(n, samplePoints).reduce((a, b) => a + b, 0);
  }
  /** `[function, length]` of curve `n` (Manim `get_nth_curve_function_with_length`). */
  getNthCurveFunctionWithLength(n: number, samplePoints = 10): [(t: number) => Point, number] {
    return [this.getNthCurveFunction(n), this.getNthCurveLength(n, samplePoints)];
  }
  /** The number of own curves (Manim `get_num_curves`). */
  getNumCurves(): number {
    return Math.floor(this.getPoints().length / 4);
  }
  /** Each own curve as a function of `t` (Manim `get_curve_functions`). */
  getCurveFunctions(): ((t: number) => Point)[] {
    return Array.from({ length: this.getNumCurves() }, (_v, i) => this.getNthCurveFunction(i));
  }
  /** `[function, length]` of each own curve (Manim `get_curve_functions_with_lengths`). */
  getCurveFunctionsWithLengths(
    opts: { samplePoints?: number | null | undefined } = {},
  ): [(t: number) => Point, number][] {
    return Array.from({ length: this.getNumCurves() }, (_v, i) =>
      this.getNthCurveFunctionWithLength(i, opts.samplePoints == null ? undefined : opts.samplePoints),
    );
  }
  /** `[startAnchors, firstHandles, secondHandles, endAnchors]` (Manim
   * `get_anchors_and_handles`). */
  getAnchorsAndHandles(): [Point[], Point[], Point[], Point[]] {
    const curves = curvesOf(this.getPoints());
    const at = (k: number): Point[] => curves.map((c) => c[k] ?? ORIGIN);
    return [at(0), at(1), at(2), at(3)];
  }
  /** The start anchor of each own curve (Manim `get_start_anchors`). */
  getStartAnchors(): Point[] {
    return this.getAnchorsAndHandles()[0];
  }
  /** The end anchor of each own curve (Manim `get_end_anchors`). */
  getEndAnchors(): Point[] {
    return this.getAnchorsAndHandles()[3];
  }
  /** The start and end anchor of each own curve, in turn (Manim `get_anchors`). */
  getAnchors(): Point[] {
    const [a1, , , a2] = this.getAnchorsAndHandles();
    return a1.flatMap((a, i) => [a, a2[i] ?? a]);
  }
  /** The length of the own path (Manim `get_arc_length`). */
  getArcLength(samplePointsPerCurve?: number | null | undefined): number {
    return Array.from({ length: this.getNumCurves() }, (_v, i) =>
      this.getNthCurveLength(i, samplePointsPerCurve == null ? undefined : samplePointsPerCurve),
    ).reduce((a, b) => a + b, 0);
  }
  /** Adds `n` curves to the own path: the curves are cut into pieces (Manim
   * `insert_n_curves`). */
  insertNCurves(n: number): this {
    const own = this.getPoints();
    const started = own.length % 4 === 1 ? own.at(-1) : undefined;
    this.setPoints(this.insertNCurvesToPointList(n, started == null ? own : own.slice(0, -1)));
    return started == null ? this : this.appendPoints([started]);
  }
  /** `points` with `n` more curves (Manim `insert_n_curves_to_point_list`). */
  insertNCurvesToPointList(n: number, points: readonly Point[]): Point[] {
    return insertCurves(n, points);
  }
  /** Each mobject has one fill colour and one stroke colour: nothing to align (Manim
   * `align_rgbas`). */
  // oxlint-disable-next-line no-unused-vars -- Manim's parameter: there is nothing to align
  alignRgbas(vmobject: Mobject): this {
    return this;
  }
  /** A copy whose own path is the part of this path from proportion `a` to `b` (Manim
   * `get_subcurve`). */
  getSubcurve(a: number, b: number): Mobject {
    return this.copy().pointwiseBecomePartial(this, a, b);
  }
  /** `"CW"` or `"CCW"`: the direction of the anchors (Manim `get_direction`). A brace gives its
   * direction as a unit vector, as in Manim. */
  getDirection(): "CW" | "CCW" | Point {
    return shoelaceDirection(this.getStartAnchors());
  }
  /** Reverses the own points (Manim `reverse_direction`). */
  reverseDirection(): this {
    return this.setPoints(this.getPoints().toReversed());
  }
  /** Reverses the own points when the direction is not `targetDirection` (Manim
   * `force_direction`). */
  forceDirection(targetDirection: "CW" | "CCW"): this {
    return this.getDirection() === targetDirection ? this : this.reverseDirection();
  }

  // VMobject: the style
  /** Sets the fill and the stroke, of the family or of this node only (Manim `set_style`). */
  setStyle(opts: StyleSettings & { family?: boolean | null | undefined } = {}): this {
    const { fillColor, fillOpacity, strokeColor, strokeWidth, strokeOpacity, family: familyValue = true } = opts;
    const family = familyValue ?? true;
    raw(this).setFill(fillColor == null ? undefined : fillColor, fillOpacity == null ? undefined : fillOpacity, family);
    raw(this).setStroke(
      strokeColor == null ? undefined : strokeColor,
      strokeWidth == null ? undefined : strokeWidth,
      strokeOpacity == null ? undefined : strokeOpacity,
      family,
    );
    return this;
  }
  /** The fill and the stroke (Manim `get_style`). `simple` has no effect: a mobject has one
   * colour and one opacity each. */
  getStyle(_opts: { simple?: boolean | null | undefined } = {}): StyleSettings {
    return {
      fillColor: this.getFillColor(),
      fillOpacity: this.getFillOpacity(),
      strokeColor: this.getStrokeColor(),
      strokeWidth: this.getStrokeWidth(),
      strokeOpacity: this.getStrokeOpacity(),
    };
  }
  /** Takes the style of `vmobject`, and with `family`, the children take the styles of its
   * children, paired evenly (Manim `match_style`). */
  matchStyle(vmobject: Mobject, opts: { family?: boolean | null | undefined } = {}): this {
    this.setStyle({ ...vmobject.getStyle({ simple: true }), family: false });
    raw(this).setCapStyle(raw(vmobject).capStyle(), false);
    raw(this).setJointType(raw(vmobject).jointType(), false);
    if (opts.family === false) return this;
    const own = this.submobjects;
    if (own.length === 0) return this;
    const theirs = vmobject.submobjects.length === 0 ? [vmobject] : vmobject.submobjects;
    const length = Math.max(own.length, theirs.length);
    for (let i = 0; i < length; i++) {
      const a = own[Math.floor((i * own.length) / length)];
      const b = theirs[Math.floor((i * theirs.length) / length)];
      if (a != null && b != null) a.matchStyle(b);
    }
    return this;
  }
  /** The ends of the stroke of the family (Manim `set_cap_style`). */
  setCapStyle(capStyle: CapStyleType): this {
    raw(this).setCapStyle(capName(capStyle), true);
    return this;
  }
  /** The ends of the stroke (Manim `cap_style`). */
  get capStyle(): CapStyleType {
    return CAP_OF[raw(this).capStyle()];
  }
  /** The corners of the stroke (Manim `joint_type`). Setting it changes the family. */
  get jointType(): LineJointType {
    return JOINT_OF[raw(this).jointType()];
  }
  set jointType(value: LineJointType) {
    raw(this).setJointType(jointName(value), true);
  }
  /** `[[r, g, b, opacity]]`, each from 0 to 1 (Manim `get_fill_rgbas`). */
  getFillRgbas(): [number, number, number, number][] {
    return [[...rgbUnit(this.getFillColor()), this.getFillOpacity()]];
  }
  /** `[[r, g, b, opacity]]` of the stroke (Manim `get_stroke_rgbas`). */
  getStrokeRgbas(): [number, number, number, number][] {
    return [[...rgbUnit(this.getStrokeColor()), this.getStrokeOpacity()]];
  }
  /** `[[r, g, b, opacity]]` of `color` (Manim `generate_rgbas_array`). */
  generateRgbasArray(color: Color, opacity: number): [number, number, number, number][] {
    return [[...rgbUnit(color), opacity]];
  }
  /** Sets the fill (`"fill_rgbas"`) or the stroke (`"stroke_rgbas"`) of the family (Manim
   * `update_rgbas_array`). */
  updateRgbasArray(
    arrayName: "fill_rgbas" | "stroke_rgbas",
    color?: Color | null | undefined,
    opacity?: number | null | undefined,
  ): this {
    if (arrayName === "fill_rgbas")
      raw(this).setFill(color == null ? undefined : color, opacity == null ? undefined : opacity, true);
    else raw(this).setStroke(color == null ? undefined : color, undefined, opacity == null ? undefined : opacity, true);
    return this;
  }
  /** `[fill colour]` (Manim `get_fill_colors`: one colour each here). */
  getFillColors(): Color[] {
    return [this.getFillColor()];
  }
  /** `[fill opacity]` (Manim `get_fill_opacities`). */
  getFillOpacities(): number[] {
    return [this.getFillOpacity()];
  }
  /** `[stroke colour]` (Manim `get_stroke_colors`). */
  getStrokeColors(): Color[] {
    return [this.getStrokeColor()];
  }
  /** `[stroke opacity]` (Manim `get_stroke_opacities`). */
  getStrokeOpacities(): number[] {
    return [this.getStrokeOpacity()];
  }
  /** Adds a filled triangle tip in the stroke colour (Manim `add_tip`). The path is
   * shortened to end at the base of the tip. A tip at the end makes the Mobject an arrow
   * for the arrow checks. */
  addTip(
    opts: {
      tipLength?: number | null | undefined;
      tipWidth?: number | null | undefined;
      atStart?: boolean | null | undefined;
    } = {},
  ): this {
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
  /** Runs `updateFunction(m, dt)` on every frame while on stage; with `callUpdater`, once now
   * with dt 0. `index` puts it at that place among the updaters of this node.
   *
   * An updater that takes `dt` runs on the real clock: in a move, it runs after the move with
   * real seconds, so its speed is the same in the move and after it. Its object is then closed
   * in the move: from the first part of the move, the move code does not read or change it.
   * With `clock: "move"`, it runs on the clock of the move: with the Manim seconds of each
   * part, together with the animations. An updater with no `dt` runs on the clock of the move. */
  addUpdater(
    updateFunction: (m: this, dt: number) => void,
    opts: {
      index?: number | null | undefined;
      callUpdater?: boolean | null | undefined;
      clock?: "move" | null | undefined;
    } = {},
  ): this {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the updater is called with this node
    const f = updateFunction as (m: Mobject, dt: number) => void;
    const list = updatersOf.get(this) ?? [];
    const entry = {
      f,
      id: register((dt: number) => {
        f(this, dt);
      }),
      real: f.length >= 2 && opts.clock !== "move",
    };
    if (opts.index == null || opts.index >= list.length) {
      raw(this).addUpdater(entry.id, false, entry.real);
      list.push(entry);
    } else {
      // The engine appends: add the updaters again in their new order, with new callback ids
      // (removing an updater frees its id).
      for (const e of list) raw(this).removeUpdater(e.id);
      list.splice(opts.index, 0, entry);
      for (const e of list) {
        if (e !== entry) {
          const g = e.f;
          e.id = register((dt: number) => {
            g(this, dt);
          });
        }
        raw(this).addUpdater(e.id, false, e.real);
      }
    }
    updatersOf.set(this, list);
    if (opts.callUpdater === true) f(this, 0);
    return this;
  }
  /** Removes `updateFunction` from the updaters of this node (Manim `remove_updater`). */
  removeUpdater(updateFunction: (m: this, dt: number) => void): this {
    const list = updatersOf.get(this) ?? [];
    for (const e of list) if (e.f === updateFunction) raw(this).removeUpdater(e.id);
    updatersOf.set(
      this,
      list.filter((e) => e.f !== updateFunction),
    );
    return this;
  }
  /** Removes the updaters of the family, or of this node only (Manim `clear_updaters`). */
  clearUpdaters(opts: { recursive?: boolean | null | undefined } = {}): this {
    const recursive = opts.recursive ?? true;
    raw(this).clearUpdaters(recursive);
    for (const m of recursive ? this.getFamily() : [this]) updatersOf.delete(m);
    return this;
  }
  /** The updaters of this node, in order (Manim `get_updaters`). */
  getUpdaters(): ((m: Mobject, dt: number) => void)[] {
    return (updatersOf.get(this) ?? []).map((e) => e.f);
  }
  /** The updaters of the family (Manim `get_family_updaters`). */
  getFamilyUpdaters(): ((m: Mobject, dt: number) => void)[] {
    return this.getFamily().flatMap((m) => m.getUpdaters());
  }
  /** The updaters of this node that take `dt`: functions of two parameters (Manim
   * `get_time_based_updaters`). */
  getTimeBasedUpdaters(): ((m: Mobject, dt: number) => void)[] {
    return this.getUpdaters().filter((f) => f.length >= 2);
  }
  /** True when an updater of this node takes `dt` (Manim `has_time_based_updater`). */
  hasTimeBasedUpdater(): boolean {
    return this.getTimeBasedUpdaters().length > 0;
  }
  /** The updaters of this node become those of `mobject` (Manim `match_updaters`). */
  matchUpdaters(mobject: Mobject): this {
    this.clearUpdaters();
    for (const f of mobject.getUpdaters()) this.addUpdater(f);
    return this;
  }
  /** Runs the updaters of the family, or of this node only (Manim `update`). */
  update(dt = 0, opts: { recursive?: boolean | null | undefined } = {}): this {
    raw(this).update(dt, opts.recursive ?? true);
    return this;
  }
  /** Pauses the updaters of the family, or of this node only (Manim `suspend_updating`). */
  suspendUpdating(opts: { recursive?: boolean | null | undefined } = {}): this {
    raw(this).suspendUpdating(opts.recursive ?? true);
    return this;
  }
  /** Resumes the updaters and runs them once (Manim `resume_updating`). */
  resumeUpdating(opts: { recursive?: boolean | null | undefined } = {}): this {
    raw(this).resumeUpdating(opts.recursive ?? true);
    return this;
  }
  /** `mob.always.nextTo(other, m.UP)` adds an updater that calls the method on every frame,
   * and calls it now (Manim `always`). The methods chain: each adds its own updater. */
  get always(): UpdaterBuilder {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a Proxy has the type of its target; the trap makes it a builder
    const self = new Proxy(
      {},
      {
        get: (_t, key) => {
          if (typeof key === "symbol") return undefined;
          return (...args: unknown[]) => {
            this.addUpdater(
              (m) => {
                const method: unknown = Reflect.get(m, key);
                if (typeof method !== "function") wrong("always", `the Mobject has no method ${key}`);
                else Reflect.apply(method, m, args);
              },
              { callUpdater: true },
            );
            return self;
          };
        },
      },
    ) as UpdaterBuilder;
    return self;
  }

  /** Manim's `.animate`: the Mobject methods change a copy, played as one animation. */
  get animate(): AnimationBuilder {
    return builder(this);
  }
}

// --- animations ------------------------------------------------------------------------

/** The options every animation takes (Manim's `Animation` keyword arguments). */
export interface AnimationOptions {
  /** The rate function: `smooth` unless the animation has another default. */
  rateFunc?: RateFunc | null | undefined;
  /** Staggers the family members: each starts when the one before it is this fraction done. */
  lagRatio?: number | null | undefined;
  /** Seconds (Manim `run_time`): 1 by default, the length of its animations for a group. The
   * `runTime` of `s.play` replaces it. */
  runTime?: number | null | undefined;
  /** Runs the rate function backwards: `rateFunc(1 - t)`. */
  reverseRateFunction?: boolean | null | undefined;
  /** The name of the animation (Manim shows it while it renders). */
  name?: string | null | undefined;
  /** Removes the mobject from the stage at the end. */
  remover?: boolean | null | undefined;
  /** Pauses the updaters of the mobject while the animation plays. */
  suspendMobjectUpdating?: boolean | null | undefined;
  /** Marks an animation that brings its mobject onto the stage (Manim `introducer`). */
  introducer?: boolean | null | undefined;
}

/** What an engine animation is made with, before its Animation exists. */
interface EngineMade {
  handle: RawAnimation;
  /** The rate function of the engine animation when none is given. */
  rate: RateFunc;
  lagRatio: number;
  introducer: boolean;
  remover: boolean;
}

/** The animations that run in JavaScript (`begin`, `interpolate` and `finish` of the class). The
 * set's operations are arrow properties over the WeakSet, so `isDriven` can be the `has`
 * operation itself: a WeakSet's own `has` needs its receiver and cannot be handed out bare. */
const drivenSet = new WeakSet<Animation>();
const drivenAnimations = {
  has: (a: Animation): boolean => drivenSet.has(a),
  add: (a: Animation): void => {
    drivenSet.add(a);
  },
};

/** True when `a` runs in JavaScript: a subclass of `m.Animation` that its class drives, not an
 * engine animation. */
export const isDriven = drivenAnimations.has;

/** The engine animation of the next Animation that is made (see `engineAnimation`). */
let made: EngineMade | undefined | null;

/** The families with points of `mobjects`, member by member (Manim
 * `get_all_families_zipped`): the zip stops at the shortest family. */
function familiesZipped(list: readonly Mobject[]): Mobject[][] {
  const families = list.map((m) => m.getFamily().filter((f) => f.hasPoints()));
  const out: Mobject[][] = [];
  for (let i = 0; families.length > 0 && families.every((f) => i < f.length); i++) {
    out.push(families.map((f) => f[i]).filter((x): x is Mobject => x != null));
  }
  return out;
}

/** One animation: it plays once. Make your own animation as in Manim: extend `m.Animation` and
 * override `interpolateMobject(alpha)` or `interpolateSubmobject(submobject, start, alpha)`.
 * Such an animation runs in JavaScript, with the engine's clock:
 *
 *   class Spin extends m.Animation {
 *     interpolateMobject(alpha: number) {
 *       this.mobject?.become(this.startingMobject!).rotate(this.rateFunc(alpha) * m.TAU);
 *     }
 *   }
 *   s.play(new Spin(square, { runTime: 2 }));
 */
export class Animation {
  /** @internal */
  readonly [ANIMATION]: RawAnimation;
  /** The animated mobject (Manim `mobject`), or undefined (`Wait`, a group). */
  mobject: Mobject | undefined | null;
  /** The copy that `begin` keeps (Manim `starting_mobject`). */
  startingMobject: Mobject | undefined | null;
  name: string | undefined | null;
  lagRatio: number;
  reverseRateFunction: boolean;
  #suspend: boolean;
  /** The rate function (Manim `rate_func`). */
  rateFunc: RateFunc;
  readonly #remover: boolean;
  readonly #introducer: boolean;
  /** True for an animation that runs in JavaScript (`begin`, `interpolate`, `finish` here). */
  readonly #driven: boolean;

  constructor(mobject?: Mobject | null | undefined, opts: AnimationOptions | null | undefined = {}) {
    opts ??= {};
    const engineMade = made;
    made = undefined;
    this.mobject = mobject;
    this.startingMobject = undefined;
    this.name = opts.name;
    this.reverseRateFunction = opts.reverseRateFunction ?? false;
    this.#suspend = opts.suspendMobjectUpdating ?? true;
    this.#remover = opts.remover ?? engineMade?.remover ?? false;
    this.#introducer = opts.introducer ?? engineMade?.introducer ?? false;
    this.lagRatio = opts.lagRatio ?? engineMade?.lagRatio ?? 0;
    this.rateFunc = opts.rateFunc ?? engineMade?.rate ?? smooth;
    if (engineMade == null) {
      this.#driven = true;
      drivenAnimations.add(this);
      this[ANIMATION] = engine.driven(
        mobject == null ? undefined : raw(mobject),
        register(() => {
          this.begin();
        }),
        register((alpha: number) => {
          this.interpolate(alpha);
        }),
        register(() => {
          this.finish();
        }),
        opts.runTime ?? 1,
      );
      if (this.#remover) this[ANIMATION].setRemover();
      return;
    }
    this.#driven = false;
    this[ANIMATION] = engineMade.handle;
    const h = this[ANIMATION];
    if (opts.rateFunc != null || this.reverseRateFunction) h.setRateFunc(rawRate(this.#engineRate()));
    if (opts.lagRatio != null) h.setLagRatio(opts.lagRatio);
    if (opts.remover === true) h.setRemover();
    if (opts.runTime != null) h.setRunTime(opts.runTime);
    if (opts.suspendMobjectUpdating != null) h.setSuspendUpdating(opts.suspendMobjectUpdating);
  }

  /** The rate function that the engine runs: `rateFunc`, backwards with `reverseRateFunction`. */
  #engineRate(): RateFunc {
    const f = this.rateFunc;
    return this.reverseRateFunction ? (t: number) => f(1 - t) : f;
  }

  /** Pauses the updaters of the mobject while the animation plays (Manim
   * `suspend_mobject_updating`). */
  get suspendMobjectUpdating(): boolean {
    return this.#suspend;
  }
  set suspendMobjectUpdating(suspend: boolean) {
    this.#suspend = suspend;
    if (!this.#driven) this[ANIMATION].setSuspendUpdating(suspend);
  }
  /** The run time in seconds (Manim `run_time`). */
  get runTime(): number {
    return this.getRunTime();
  }
  set runTime(seconds: number) {
    this.setRunTime(seconds);
  }
  /** Prepares the animation and sets the start (Manim `begin`). The engine calls it when the
   * animation starts; call it yourself only to drive an animation in an updater. */
  begin(): void {
    if (!this.#driven) {
      this[ANIMATION].begin();
      return;
    }
    this.startingMobject = this.createStartingMobject();
    if (this.suspendMobjectUpdating) this.mobject?.suspendUpdating();
    this.interpolate(0);
  }
  /** Sets the end (Manim `finish`). */
  finish(): void {
    if (!this.#driven) {
      this[ANIMATION].finish();
      return;
    }
    this.interpolate(1);
    if (this.suspendMobjectUpdating) this.mobject?.resumeUpdating();
  }
  /** Removes the mobject from `scene` when the animation is a remover (Manim
   * `clean_up_from_scene`). The engine does this at the end of a play. */
  cleanUpFromScene(scene: Scene): void {
    if (this.isRemover() && this.mobject != null) scene.remove(this.mobject);
  }
  /** A copy of the mobject, which `begin` keeps (Manim `create_starting_mobject`). */
  createStartingMobject(): Mobject | undefined | null {
    return this.mobject?.copy();
  }
  /** The mobjects of the animation (Manim `get_all_mobjects`). */
  getAllMobjects(): Mobject[] {
    return [this.mobject, this.startingMobject].filter((x): x is Mobject => x != null);
  }
  /** The family members with points of each of `getAllMobjects()`, zipped (Manim
   * `get_all_families_zipped`). */
  getAllFamiliesZipped(): Mobject[][] {
    return familiesZipped(this.getAllMobjects());
  }
  /** Runs the updaters of the other mobjects of the animation (Manim `update_mobjects`). */
  updateMobjects(dt: number): void {
    for (const m of this.getAllMobjectsToUpdate()) m.update(dt);
  }
  /** `getAllMobjects()` without the animated mobject (Manim `get_all_mobjects_to_update`). */
  getAllMobjectsToUpdate(): Mobject[] {
    return this.getAllMobjects().filter((m) => m !== this.mobject);
  }
  /** Sets the animation at linear progress `alpha`, 0 to 1 (Manim `interpolate`). */
  interpolate(alpha: number): void {
    if (this.#driven) this.interpolateMobject(alpha);
    else this[ANIMATION].interpolate(alpha);
  }
  /** Sets the mobject at linear progress `alpha` (Manim `interpolate_mobject`): calls
   * `interpolateSubmobject` for each family member, with its own progress. */
  interpolateMobject(alpha: number): void {
    if (!this.#driven) {
      this[ANIMATION].interpolate(alpha);
      return;
    }
    const families = this.getAllFamiliesZipped();
    families.forEach((members, i) => {
      const [submobject, starting, ...rest] = members;
      if (submobject == null || starting == null) return;
      const subAlpha = this.getSubAlpha(alpha, i, families.length);
      // Manim passes the extra members (an outline, a target copy) before alpha.
      const step: unknown = Reflect.get(this, "interpolateSubmobject");
      if (typeof step === "function") Reflect.apply(step, this, [submobject, starting, ...rest, subAlpha]);
    });
  }
  /** Sets one family member at its progress (Manim `interpolate_submobject`). It does nothing
   * here: an animation that you write overrides it. */
  // oxlint-disable-next-line no-unused-vars -- Manim's signature: an animation that you write uses them
  interpolateSubmobject(submobject: Mobject, startingSubmobject: Mobject, alpha: number): this {
    return this;
  }
  /** The progress of member `index` of `numSubmobjects`, with `lagRatio` and the rate function
   * (Manim `get_sub_alpha`). */
  getSubAlpha(alpha: number, index: number, numSubmobjects: number): number {
    const full = (numSubmobjects - 1) * this.lagRatio + 1;
    const t = Math.min(1, Math.max(0, alpha * full - index * this.lagRatio));
    return this.reverseRateFunction ? this.rateFunc(1 - t) : this.rateFunc(t);
  }
  setRunTime(runTime: number): this {
    this[ANIMATION].setRunTime(runTime);
    return this;
  }
  /** The run time in seconds: the one that was set, or the default of the animation. */
  getRunTime(): number {
    return this[ANIMATION].runTime();
  }
  /** Manim `set_rate_func`: a built-in rate function such as `m.smooth`, or any `(t) => number`. */
  setRateFunc(rateFunc: RateFunc): this {
    this.rateFunc = rateFunc;
    if (!this.#driven) this[ANIMATION].setRateFunc(rawRate(this.#engineRate()));
    return this;
  }
  getRateFunc(): RateFunc {
    return this.rateFunc;
  }
  /** Sets `lagRatio`, as the `lagRatio` option does. */
  setLagRatio(lagRatio: number): this {
    this.lagRatio = lagRatio;
    if (!this.#driven) this[ANIMATION].setLagRatio(lagRatio);
    return this;
  }
  setName(name: string): this {
    this.name = name;
    return this;
  }
  /** True when the animation removes its mobject at the end. */
  isRemover(): boolean {
    return this.#remover;
  }
  /** True when the animation brings its mobject onto the stage. */
  isIntroducer(): boolean {
    return this.#introducer;
  }
}

/** The options of `m.Mobject(opts)` (Manim's keyword arguments). */
export interface MobjectOptions {
  color?: Color | null | undefined;
  name?: string | null | undefined;
  target?: Mobject | null | undefined;
  zIndex?: number | null | undefined;
}

/** `m.Mobject(opts)` makes an empty Mobject, as Manim's `Mobject()`. `instanceof m.Mobject`
 * is true for every node. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the Proxy adds the call of Manim's `Mobject()` to the class
export const callableMobject = new Proxy(Mobject, {
  apply(target, _this, args: [(MobjectOptions | null | undefined)?]) {
    const o = args[0] ?? {};
    const mob = new target(engine.vGroup([]));
    if (o.color != null) mob.setColor(o.color);
    if (o.name != null) mob.name = o.name;
    if (o.target != null) mob.target = o.target;
    if (o.zIndex != null) mob.setZIndex(o.zIndex);
    return mob;
  },
}) as typeof Mobject & ((opts?: MobjectOptions | null | undefined) => Mobject);

/** The options of an engine animation that are not Manim's keyword arguments of its call. */
export interface EngineDefaults {
  rate?: RateFunc | null | undefined;
  lagRatio?: number | null | undefined;
  introducer?: boolean | null | undefined;
  remover?: boolean | null | undefined;
}

/** An engine animation as an Animation (or a subclass `Cls`): `opts` are the caller's options,
 * `defaults` the defaults of the engine animation. */
export function engineAnimation<T extends Animation>(
  Cls: new (mobject?: Mobject | null | undefined, opts?: AnimationOptions | null | undefined) => T,
  handle: RawAnimation,
  mobject: Mobject | undefined | null,
  opts: AnimationOptions & {
    pathArc?: number | null | undefined;
    shift?: Point | null | undefined;
    scale?: number | null | undefined;
    pathFunc?: PathFunc | null | undefined;
  },
  defaults: EngineDefaults,
): T {
  made = {
    handle,
    rate: defaults.rate ?? smooth,
    lagRatio: defaults.lagRatio ?? 0,
    introducer: defaults.introducer ?? false,
    remover: defaults.remover ?? false,
  };
  const a = new Cls(mobject, opts);
  if (opts.shift != null) handle.setShift(opts.shift);
  if (opts.scale != null) handle.setScale(opts.scale);
  if (opts.pathArc != null) handle.setPathArc(opts.pathArc);
  if (opts.pathFunc != null) {
    const f = opts.pathFunc;
    handle.setPathFunc(register((starts: Point[], ends: Point[], t: number) => f(starts, ends, t)));
  }
  return a;
}

/** Manim's `path_func`: the points at progress `alpha`, from the start points and the end
 * points of one family member. */
export type PathFunc = (startPoints: Point[], endPoints: Point[], alpha: number) => Point[];

/** The Mobject methods that return the Mobject (they chain on `.animate`). */
export type Chaining = {
  [K in Exclude<keyof Mobject, "animate" | "always">]: Mobject[K] extends (...args: never[]) => Mobject ? K : never;
}[Exclude<keyof Mobject, "animate" | "always">];

/** The chaining Mobject methods of `mob.animate`: each returns the builder. */
export type BuilderMethods = {
  [K in Chaining]: (...args: Parameters<Mobject[K]>) => AnimationBuilder;
};

/** `mob.always`: each Mobject method that chains adds an updater that calls it. */
export type UpdaterBuilder = {
  [K in Chaining]: (...args: Parameters<Mobject[K]>) => UpdaterBuilder;
};

/** `mob.animate.shift(m.UP).setColor(c)`, or `mob.animate({ rateFunc, pathArc }).shift(m.UP)`: an
 * Animation to a copy of `mob` that the chained Mobject methods change. */
export type AnimationBuilder = Animation &
  BuilderMethods &
  ((opts: AnimationOptions & { pathArc?: number | null | undefined }) => AnimationBuilder);

/** Sets the options of a made animation, as the options of its call would. */
function configure(a: Animation, o: AnimationOptions & { pathArc?: number | null | undefined }): void {
  const h = a[ANIMATION];
  if (o.reverseRateFunction != null) a.reverseRateFunction = o.reverseRateFunction;
  if (o.rateFunc != null || o.reverseRateFunction === true) a.setRateFunc(o.rateFunc ?? a.rateFunc);
  if (o.lagRatio != null) a.setLagRatio(o.lagRatio);
  if (o.remover === true) h.setRemover();
  if (o.runTime != null) h.setRunTime(o.runTime);
  if (o.pathArc != null) h.setPathArc(o.pathArc);
  if (o.suspendMobjectUpdating != null) h.setSuspendUpdating(o.suspendMobjectUpdating);
  if (o.name != null) a.name = o.name;
}

function builder(m: Mobject): AnimationBuilder {
  const target = m.copy();
  const animation = engineAnimation(Animation, engine.animateTo(raw(m), raw(target)), m, {}, {});
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a Proxy has the type of its target; the traps make it a builder
  const self = new Proxy(() => undefined, {
    apply(_t, _this, args: unknown[]) {
      configure(animation, isOptions(args[0]) ? args[0] : {});
      return self;
    },
    get(_t, key) {
      if (typeof key === "symbol" || key in animation) {
        const value: unknown = Reflect.get(animation, key);
        return typeof value === "function" ? value.bind(animation) : value;
      }
      const method: unknown = Reflect.get(target, key);
      if (typeof method !== "function") return undefined;
      return (...args: unknown[]) => {
        Reflect.apply(method, target, args);
        return self;
      };
    },
    set(_t, key, value) {
      return Reflect.set(animation, key, value);
    },
    getPrototypeOf() {
      return Animation.prototype;
    },
  }) as unknown as AnimationBuilder;
  return self;
}

/** Animations as `s.play` and the groups take them: arrays flatten. */
export type Animations = Animation | readonly Animations[];

/** The Animations of rest arguments, arrays flattened. */
export function animationList(items: readonly Animations[]): Animation[] {
  return items.flatMap((v) => (v instanceof Animation ? [v] : animationList(v)));
}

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
    typeof v === "object" && v != null && !Array.isArray(v) && !(v instanceof Mobject) && !(v instanceof Animation)
  );
}

/** Rest arguments `T` with an optional options object `O` last. */
export function split<T, O>(args: readonly (T | O)[]): [T[], O | undefined | null] {
  const last = args.at(-1);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- an options object is the last argument only
  return isOptions(last) ? [args.slice(0, -1) as T[], last as O] : [[...args] as T[], undefined];
}

/** The engine animations of rest arguments (arrays flatten), each checked. */
export function animations(label: string, items: readonly Animations[]): RawAnimation[] {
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

/** The shape functions that Circumscribe draws as a circle: geometry.ts adds `m.Circle`. */
export const circleFrames = new WeakSet<object>();
/** The animations of `tracker.animate`. */
export interface TrackerMethods {
  setValue(value: number): Animation;
  incrementValue(delta: number): Animation;
}

/** `tracker.animate`: `.setValue(v)` and `.incrementValue(d)`, or called with the animation
 * options first, as `mob.animate`. */
export type TrackerBuilder = TrackerMethods & ((opts: AnimationOptions) => TrackerMethods);

/** A number that animations change and updaters read. */
export class ValueTrackerObject {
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
    mobject1: ValueTrackerObject,
    mobject2: ValueTrackerObject,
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
      setValue: (value) => engineAnimation(Animation, t.animateTo(value), undefined, options, {}),
      incrementValue: (delta) => engineAnimation(Animation, t.animateBy(delta), undefined, options, {}),
    };
    const call = (opts: AnimationOptions): TrackerMethods => {
      options = opts;
      return methods;
    };
    return Object.assign(call, methods);
  }
}

/** A ValueTracker. */
export type ValueTracker = ValueTrackerObject;
/** `ValueTracker(value)` (Manim; called without `new`). */
export function ValueTracker(value = 0): ValueTracker {
  return new ValueTrackerObject(value);
}

// --- shapes ----------------------------------------------------------------------------

/** The style options of every shape (Manim's VMobject keyword arguments). `color` sets the
 * fill and stroke colours; `fillColor` and `strokeColor` then replace one of them. */
export interface StyleOptions {
  color?: Color | null | undefined;
  fillColor?: Color | null | undefined;
  fillOpacity?: number | null | undefined;
  strokeColor?: Color | null | undefined;
  strokeWidth?: number | null | undefined;
  strokeOpacity?: number | null | undefined;
}

/** `m` with the style options applied, in Manim's order. */
export function styled<T extends Mobject>(m: T, style: StyleOptions): T {
  if (style.color != null) raw(m).setColor(style.color, true);
  raw(m).setFill(
    style.fillColor == null ? undefined : style.fillColor,
    style.fillOpacity == null ? undefined : style.fillOpacity,
    true,
  );
  raw(m).setStroke(
    style.strokeColor == null ? undefined : style.strokeColor,
    style.strokeWidth == null ? undefined : style.strokeWidth,
    style.strokeOpacity == null ? undefined : style.strokeOpacity,
    true,
  );
  return m;
}

/** A new shape with the style options applied, in Manim's order. */
function shape(make: () => RawMobject, style: StyleOptions): Mobject {
  return styled(wrap(make()), style);
}

/** A text weight (Manim's `weight` and `t2w`): a Pango name (`m.NORMAL`, `m.BOLD`, `m.MEDIUM`,
 * …) or a number from 1 to 1000 (400 is `NORMAL`, 700 is `BOLD`). The house font draws 600 and
 * more with its semibold face, and a lighter weight with its regular face. A project font
 * needs a file of the exact weight (or a variable file whose weight axis has it). */
export type Weight = string | number;
/** A text slant (Manim's `slant` and `t2s`): `"ITALIC"` draws the italic face of the family (a
 * project family with no italic file is an error; the built-in families have no italic face and
 * draw a faux italic), and `"OBLIQUE"` slants the upright face (a faux italic). */
export type Slant = string;

/** The number of each Pango weight name. */
const WEIGHTS: Readonly<Record<string, number>> = {
  THIN: 100,
  ULTRALIGHT: 200,
  LIGHT: 300,
  SEMILIGHT: 350,
  BOOK: 380,
  NORMAL: 400,
  MEDIUM: 500,
  SEMIBOLD: 600,
  BOLD: 700,
  ULTRABOLD: 800,
  HEAVY: 900,
  ULTRAHEAVY: 1000,
};

/** The number of the weight `w` (a Pango name, or a number from 1 to 1000). */
export function weightNumber(label: string, w: Weight): number {
  const n = typeof w === "number" ? w : (WEIGHTS[w.toUpperCase()] ?? (/^\d+$/.test(w) ? Number(w) : Number.NaN));
  if (!Number.isInteger(n) || n < 1 || n > 1000) {
    wrong(
      label,
      `the weight ${JSON.stringify(w)} is not a Pango weight name or a whole number from 1 to 1000`,
      `use m.NORMAL, m.BOLD, another Pango name (${Object.keys(WEIGHTS).join(", ")}) or a number such as 600`,
    );
  }
  return n;
}
/** The slant of the engine for a Pango slant name. */
function slantOf(s: Slant): TextSlant {
  const name = s.toUpperCase();
  return name === "ITALIC" ? "italic" : name === "OBLIQUE" ? "oblique" : "upright";
}

/** The face options of a text, a number or a code block: the request to the font resolver. */
export interface FaceOptions {
  /** The font family (Manim's `font`): a family of the project's fonts
   * (`theme.picture.fonts`), `"Nunito Sans"` (the house font), `"JetBrains Mono"` (the
   * built-in monospace face, weight 400 only), or `"Monospace"`: the family of the mono role
   * (the theme's `monoFont`). The default is the theme's font of the text's `role`. The case of the name is not significant.
   * A family that does not exist, or a weight or an italic that it has no file for, is an error
   * at the call. */
  font?: string | undefined | null;
  /** The role of the text: the font and the weight that it gets when it gives none. `"body"`
   * is the theme's `bodyFont` and `bodyWeight`, `"heading"` its `headingFont` and
   * `headingWeight` (the cards and the docked heading use it), and `"mono"` its `monoFont` and
   * `monoWeight` (as `m.Code`). In `m.theme` they are the house font, and JetBrains Mono for
   * `"mono"`. */
  role?: TextRole | null | undefined;
  /** The weight; the default is the weight of the role. */
  weight?: Weight | undefined | null;
  slant?: Slant | null | undefined;
}

/** The request to the font resolver of a text of `label` with these options. */
export function faceStyle(label: string, o: FaceOptions, role: TextRole): FaceStyle {
  return {
    ...(o.font == null ? {} : { font: o.font }),
    role: o.role ?? role,
    ...(o.weight == null ? {} : { weight: weightNumber(label, o.weight) }),
    slant: slantOf(o.slant ?? NORMAL),
  };
}

/** The options of Text and MarkupText (Manim's keyword arguments). */
export interface TextOptions extends FaceOptions {
  fontSize?: number | null | undefined;
  color?: Color | null | undefined;
  fillOpacity?: number | null | undefined;
  strokeWidth?: number | null | undefined;
  /** Manim's `line_spacing`: -1 (the default) is the font's spacing; another value puts the
   * baselines `(1 + lineSpacing) / 1.3` times as far apart. */
  lineSpacing?: number | null | undefined;
  /** A colour for each occurrence of a substring, or for a slice `"[start:end]"` of the
   * text (spaces count). A later key wins where two overlap. */
  t2c?: Readonly<Record<string, Color>> | null | undefined;
  /** A slant for each key, as `t2c`. */
  t2s?: Readonly<Record<string, Slant>> | null | undefined;
  /** A weight for each key, as `t2c`. */
  t2w?: Readonly<Record<string, Weight>> | null | undefined;
  /** A colour gradient for each key, as `t2c`. */
  t2g?: Readonly<Record<string, readonly Color[]>> | null | undefined;
  /** Colours spread over the characters, first to last. */
  gradient?: readonly Color[] | null | undefined;
  /** The number of spaces for each tab. */
  tabWidth?: number | null | undefined;
  /** Scales the text to this height. */
  height?: number | null | undefined;
  /** Scales the text to this width. */
  width?: number | null | undefined;
}

/** Manim's `_find_indexes`: the [start, end) character ranges of `key` in `text`. */
function textRanges(key: string, text: string): [number, number][] {
  const chars = Array.from(text);
  const slice = /^\[(-?\d*):(-?\d*)\]$/.exec(key);
  if (slice != null) {
    const n = chars.length;
    const at = (x: string | undefined | null, d: number): number => {
      const v = x == null || x === "" ? d : Number(x);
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
  gradient: readonly Color[] | undefined | null,
  t2g: Readonly<Record<string, readonly Color[]>>,
): void {
  const glyphs = mob.submobjects;
  const index = glyphIndexes(text);
  const paint = (from: number, to: number, colors: readonly Color[]): void => {
    const ids = index.slice(from, to).filter((i) => i >= 0);
    gradientColors(colors, ids.length).forEach((c, k) => glyphs[ids[k] ?? -1]?.setColor(c));
  };
  if (gradient != null) paint(0, index.length, gradient);
  for (const [key, colors] of Object.entries(t2g)) {
    for (const [a, b] of textRanges(key, text)) paint(a, b, colors);
  }
}

/** Text in a font family (Manim `Text`); the house font by default. All on-screen words use Text. Its submobjects are the
 * glyphs, one for each character that is not whitespace. */
export function Text(text: string, opts: TextOptions = {}): Mobject {
  const {
    fontSize: fontSizeValue = 48,
    color: colorValue = ink(),
    fillOpacity: fillOpacityValue = 1,
    strokeWidth: strokeWidthValue = 0,
    lineSpacing: lineSpacingValue = -1,
    t2c: t2cValue = {},
    t2s: t2sValue = {},
    t2w: t2wValue = {},
    t2g: t2gValue = {},
    gradient,
    tabWidth: tabWidthValue = 4,
    height,
    width,
  } = opts;
  const fontSize = fontSizeValue ?? 48;
  const color = colorValue ?? ink();
  const fillOpacity = fillOpacityValue ?? 1;
  const strokeWidth = strokeWidthValue ?? 0;
  const lineSpacing = lineSpacingValue ?? -1;
  const t2c = t2cValue ?? {};
  const t2s = t2sValue ?? {};
  const t2w = t2wValue ?? {};
  const t2g = t2gValue ?? {};
  const tabWidth = tabWidthValue ?? 4;
  const content = text.replaceAll("\t", " ".repeat(tabWidth));
  const mob = wrap(
    engine.text(content, {
      size: fontSize,
      color,
      face: faceStyle("Text", opts, "body"),
      ...(lineSpacing === -1 ? {} : { lineSpacing: (1 + lineSpacing) / 1.3 }),
      t2c: Object.entries(t2c),
      t2w: Object.entries(t2w).map(([k, w]) => [k, weightNumber("Text", w)]),
      t2s: Object.entries(t2s).map(([k, v]) => [k, slantOf(v)]),
    }),
  );
  textGradients(mob, content, gradient, t2g);
  if (fillOpacity !== 1) mob.setFill({ opacity: fillOpacity });
  if (strokeWidth !== 0) mob.setStroke({ width: strokeWidth });
  if (height != null) mob.scaleToFitHeight(height);
  if (width != null) mob.scaleToFitWidth(width);
  return mob;
}

/** The options of Image. */
export interface ImageOptions {
  /** The height in scene units (default 2, or what `width` gives). */
  height?: number | null | undefined;
  /** The width in scene units. */
  width?: number | null | undefined;
}

/** A picture from a file of the video or of a kit, an object of the scene like a shape: it
 * moves, scales, rotates and fades (`fadeIn`, `setOpacity`), and the frame crops it. `file` is an
 * imported file: `import shot from "./pictures/shot.png"`, then `m.Image(shot)`. PNG, JPEG and
 * WebP are shown as they are, a GIF shows its first frame, and an SVG is a picture. It is 2 units
 * high, as wide as the file's ratio gives. `aula check` reports a file that is not a picture or
 * that is too large at the line of this call. Make it in a move, in the timeline or in a card (the
 * title card too). A picture has no stroke. */
export function Image(file: Asset, opts: ImageOptions = {}): Mobject {
  const used = new Error("m.Image");
  const { height, width } = opts;
  if (placing == null) {
    fault(
      `m.Image(${JSON.stringify(isAsset(file) ? file.file : file)}): called outside a chapter`,
      "make the picture in the timeline, in a move or in a card, which run in a chapter",
    );
  }
  const found = placing.asset(file, used, "m.Image");
  if (isDiagnostic(found)) throw new AulaError(found);
  const probed = probePicture(found);
  if (typeof probed === "string") {
    throw new AulaError(found.fail("asset-file", `m.Image: ${JSON.stringify(found.path)} ${probed}`));
  }
  const mob = wrap(engine.image(found.path, probed.mime, probed.width, probed.height, probed.bytes));
  if (height != null) mob.scaleToFitHeight(height);
  if (width != null) mob.scaleToFitWidth(width);
  return mob;
}

/** The background panel of Code (Manim's `background_config`). Colours default to the
 * formatter style's panel. */
export interface CodeBackgroundConfig {
  buff?: number | null | undefined;
  fillColor?: Color | null | undefined;
  fillOpacity?: number | null | undefined;
  strokeColor?: Color | null | undefined;
  strokeWidth?: number | null | undefined;
  cornerRadius?: number | null | undefined;
}

/** The text of Code (Manim's `paragraph_config`). */
/** The text options of a code block: its size, its spacing, and its face (the mono role unless
 * it names another family or role). */
export interface CodeParagraphConfig extends FaceOptions {
  fontSize?: number | null | undefined;
  /** Extra space between lines, in ems: 0.5 puts the baselines 1.5 ems apart. */
  lineSpacing?: number | null | undefined;
}

/** The options of Code (Manim's keyword arguments). */
export interface CodeOptions {
  /** The source code. */
  codeString: string;
  /** A language name or file extension: typescript (ts), javascript (js), json, rust (rs),
   * python (py) or bash (sh, shell). Omitted: plain text. */
  language?: string | null | undefined;
  /** The colour theme: "dark" (the default) or "light". */
  formatterStyle?: "dark" | "light" | null | undefined;
  tabWidth?: number | null | undefined;
  addLineNumbers?: boolean | null | undefined;
  lineNumbersFrom?: number | null | undefined;
  background?: "rectangle" | "window" | null | undefined;
  backgroundConfig?: CodeBackgroundConfig | null | undefined;
  paragraphConfig?: CodeParagraphConfig | null | undefined;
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
  get lineNumbers(): Mobject | undefined | null {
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

/** Source code with syntax highlighting (Manim `Code`): `Code({ codeString, language })`. The
 * engine has the grammars of bat. A language with no grammar is an error at the call; no
 * language is plain text. */
export function Code(opts: CodeOptions): CodeMobject {
  const style = opts.formatterStyle ?? "dark";
  const bg = opts.backgroundConfig ?? {};
  const text = opts.paragraphConfig ?? {};
  const from = opts.lineNumbersFrom ?? 1;
  if (!Number.isSafeInteger(from)) wrong("Code", `lineNumbersFrom must be an integer; got ${String(from)}`);
  const block = engine.code(opts.codeString, {
    ...(opts.language == null ? {} : { language: opts.language }),
    formatterStyle: style,
    tabWidth: opts.tabWidth ?? 4,
    addLineNumbers: opts.addLineNumbers ?? true,
    lineNumbersFrom: BigInt(from),
    background: opts.background ?? "rectangle",
    buff: bg.buff ?? 0.3,
    ...(bg.fillColor == null ? {} : { fillColor: bg.fillColor }),
    fillOpacity: bg.fillOpacity ?? 1,
    ...(bg.strokeColor == null ? {} : { strokeColor: bg.strokeColor }),
    strokeWidth: bg.strokeWidth ?? 1,
    cornerRadius: bg.cornerRadius ?? 0.2,
    fontSize: text.fontSize ?? 24,
    lineSpacing: text.lineSpacing ?? 0.5,
    face: faceStyle("Code", text, "mono"),
  });
  return new CodeMobject(block);
}

/** The options of MathTex and Tex (Manim's keyword arguments). */
export interface TexOptions {
  fontSize?: number | null | undefined;
  color?: Color | null | undefined;
  /** Put between the arguments: " " for MathTex, "" for Tex. */
  argSeparator?: string | null | undefined;
  /** Each occurrence becomes a group of its own, inside its part. */
  substringsToIsolate?: readonly string[] | null | undefined;
  /** Each key becomes a group of its own, inside its part, in the colour. */
  texToColorMap?: Readonly<Record<string, Color>> | null | undefined;
}

/** An isolated substring: its LaTeX and the group that holds its glyphs (Manim's
 * `id_to_vgroup_dict`). The glyphs stay children of their part; the group is not in the tree. */
interface IsolatedTex {
  readonly tex: string;
  readonly group: Mobject;
}

/** One tex string and its runs: an isolated run is a substring to isolate. */
interface TexPart {
  tex: string;
  runs: { tex: string; isolated: boolean }[];
}

/** Manim's `_locate_first_match`: the first match in `s` of the substrings, the longest one at
 * the same place. */
function firstMatch(isolate: readonly string[], s: string): { at: number; tex: string } | undefined | null {
  let best: { at: number; tex: string } | undefined | null;
  for (const x of isolate) {
    const at = s.indexOf(x);
    if (at < 0) continue;
    if (best == null || at < best.at || (at === best.at && x.length > best.tex.length)) best = { at, tex: x };
  }
  return best;
}

/** Manim's `_prepare_tex_strings` and `_join_tex_strings_with_unique_deliminters`: the
 * `{{ … }}` groups split the strings, and each tex string is cut into runs at the substrings to
 * isolate. A substring that is the whole tex string is the part itself. */
function texParts(strings: readonly string[], isolate: readonly string[]): TexPart[] {
  let pieces = strings.flatMap((s) => s.split(/{{(.*?)}}/));
  if (pieces.length > strings.length) pieces = pieces.map((p) => p.trim());
  const substrings = isolate.filter((x) => x !== "");
  return pieces
    .filter((p) => p !== "")
    .map((tex) => {
      const runs: TexPart["runs"] = [];
      let rest = tex;
      for (let m = firstMatch(substrings, rest); m != null; m = firstMatch(substrings, rest)) {
        if (m.at > 0) runs.push({ tex: rest.slice(0, m.at), isolated: false });
        runs.push({ tex: m.tex, isolated: m.tex !== tex });
        rest = rest.slice(m.at + m.tex.length);
      }
      if (rest !== "") runs.push({ tex: rest, isolated: false });
      return { tex, runs };
    });
}

let readIsolated: (f: MathTexMobject) => readonly (readonly IsolatedTex[])[];
let writeIsolated: (f: MathTexMobject, isolated: readonly (readonly IsolatedTex[])[]) => void;

/** Gives `to`, a copy of `from`, the groups of the isolated substrings of `from`, made of the
 * glyphs of `to` at the same places in the family (Manim's copy of `id_to_vgroup_dict`). */
export function withIsolatedOf<T extends MathTexMobject>(to: T, from: MathTexMobject): T {
  const family = from.getFamily();
  const copied = to.getFamily();
  const glyph = (g: Mobject): Mobject[] => {
    const c = copied[family.indexOf(g)];
    return c == null ? [] : [c];
  };
  writeIsolated(
    to,
    readIsolated(from).map((part) =>
      part.map((x) => ({ tex: x.tex, group: VGroup(x.group.submobjects.flatMap(glyph)) })),
    ),
  );
  return to;
}

/** A formula: Manim's `MathTex` or `Tex`. Its submobjects are the parts, one for each
 * argument and `{{ … }}` group; each part's submobjects are its glyphs. An isolated substring
 * is a group that holds the same glyphs, outside the tree, as in Manim. */
export class MathTexMobject extends Mobject {
  #texStrings: readonly string[];
  #isolated: readonly (readonly IsolatedTex[])[] = [];
  /** The whole LaTeX (Manim `tex_string`). */
  readonly texString: string;

  /** @internal */
  constructor(handle: RawMobject, texStrings: readonly string[], texString: string) {
    super(handle);
    this.#texStrings = texStrings;
    this.texString = texString;
  }
  static {
    readIsolated = (f) => f.#isolated;
    writeIsolated = (f, isolated) => {
      f.#isolated = isolated;
    };
  }
  /** The LaTeX of each part (Manim `tex_strings`). */
  get texStrings(): readonly string[] {
    return this.#texStrings;
  }
  static {
    readIsolated = (f) => f.#isolated;
  }
  /** The whole LaTeX (Manim `get_tex_string`). */
  getTexString(): string {
    return this.texString;
  }
  /** Sets the opacity of the parts and isolated substrings that match `tex`; with
   * `remainingOpacity`, the rest takes that opacity first (Manim `set_opacity_by_tex`). */
  setOpacityByTex(tex: string, opacity = 0.5, remainingOpacity?: number | null | undefined): this {
    if (remainingOpacity != null) this.setOpacity(remainingOpacity);
    for (const part of partsByTex(this, tex)) part.setOpacity(opacity);
    return this;
  }
  /** Sorts the parts by their LaTeX (Manim `sort_alphabetically`). */
  sortAlphabetically(): this {
    const parts = this.submobjects.map((part, i) => ({
      part,
      tex: this.#texStrings[i] ?? "",
      isolated: this.#isolated[i] ?? [],
    }));
    parts.sort((a, b) => (a.tex < b.tex ? -1 : a.tex > b.tex ? 1 : 0));
    this.remove(...parts.map((p) => p.part));
    this.add(...parts.map((p) => p.part));
    this.#texStrings = parts.map((p) => p.tex);
    this.#isolated = parts.map((p) => p.isolated);
    return this;
  }

  override copy(): MathTexMobject {
    return withIsolatedOf(new MathTexMobject(raw(this).copy(), this.texStrings, this.texString), this);
  }
  /** The first part or isolated substring whose LaTeX is `tex`, or undefined (Manim
   * `get_part_by_tex`, which gives `None`). */
  getPartByTex(tex: string): Mobject | undefined | null {
    return partsByTex(this, tex)[0];
  }
  /** Colours every part and isolated substring whose LaTeX is `tex` (Manim `set_color_by_tex`). */
  setColorByTex(tex: string, color: Color): this {
    for (const part of partsByTex(this, tex)) part.setColor(color);
    return this;
  }
  setColorByTexToColorMap(texsToColorMap: Readonly<Record<string, Color>>): this {
    for (const [tex, color] of Object.entries(texsToColorMap)) this.setColorByTex(tex, color);
    return this;
  }
  /** The index of `part` among the parts. */
  indexOfPart(part: Mobject): number {
    const i = this.submobjects.indexOf(part);
    if (i < 0) wrong("indexOfPart", "the Mobject is not a part of this formula");
    return i;
  }
}

/** The parts and isolated substrings of `f` whose LaTeX is `tex`, in Manim's order: each part,
 * then its isolated substrings (Manim's `matched_strings_and_ids` and `id_to_vgroup_dict`). */
function partsByTex(f: MathTexMobject, tex: string): Mobject[] {
  const out: Mobject[] = [];
  const isolated = readIsolated(f);
  for (const [i, part] of f.submobjects.entries()) {
    if (f.texStrings[i] === tex) out.push(part);
    for (const x of isolated[i] ?? []) if (x.tex === tex) out.push(x.group);
  }
  return out;
}

/** A formula as a type: what MathTex and Tex return. */
export type MathTex = MathTexMobject;
/** What Tex returns. */
export type Tex = MathTexMobject;

function formula(name: "MathTex" | "Tex", strings: readonly string[], opts: TexOptions): MathTexMobject {
  const text = name === "Tex";
  const {
    fontSize: fontSizeValue = 48,
    color: colorValue = ink(),
    argSeparator: argSeparatorValue = text ? "" : " ",
    substringsToIsolate: substringsToIsolateValue = [],
    texToColorMap: texToColorMapValue = {},
  } = opts;
  const fontSize = fontSizeValue ?? 48;
  const color = colorValue ?? ink();
  const argSeparator = argSeparatorValue ?? (text ? "" : " ");
  const substringsToIsolate = substringsToIsolateValue ?? [];
  const texToColorMap = texToColorMapValue ?? {};
  if (!Number.isFinite(fontSize)) wrong(name, `fontSize must be a finite number; got ${String(fontSize)}`);
  const parts = texParts(strings, [...substringsToIsolate, ...Object.keys(texToColorMap)]);
  const runs = parts.flatMap((p, i) =>
    p.runs.map((r, j) => ({ ...r, after: j === p.runs.length - 1 && i < parts.length - 1 ? argSeparator : "" })),
  );
  const glyphs = texGlyphs(
    name,
    runs.map((r) => r.tex),
    runs.map((r) => r.after),
    fontSize,
  );
  let next = 0;
  const parted = parts.map((p) => p.runs.map(() => glyphs[next++] ?? []));
  const handle = engine.tex(
    name,
    parted.map((part) => part.flat()),
    color,
  );
  const texStrings = parts.map((p) => p.tex);
  const f = new MathTexMobject(handle, texStrings, texStrings.join(argSeparator));
  // Each isolated run: a group of the glyphs of its part, outside the tree.
  writeIsolated(
    f,
    parts.map((p, i) => {
      const glyphsOfPart = f.submobjects[i]?.submobjects ?? [];
      let at = 0;
      return p.runs.flatMap((r, j) => {
        const n = parted[i]?.[j]?.length ?? 0;
        at += n;
        return r.isolated ? [{ tex: r.tex, group: VGroup(glyphsOfPart.slice(at - n, at)) }] : [];
      });
    }),
  );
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

/** The options of `m.VMobject` (Manim's keyword arguments). */
export interface VMobjectOptions extends StyleOptions {
  jointType?: LineJointType | null | undefined;
  capStyle?: CapStyleType | null | undefined;
  closeNewPoints?: boolean | null | undefined;
  preFunctionHandleToAnchorScaleFactor?: number | null | undefined;
  makeSmoothAfterApplyingFunctions?: boolean | null | undefined;
  toleranceForPointEquality?: number | null | undefined;
  /** 4: a curve is a cubic Bézier curve. Another value is an error. */
  nPointsPerCubicCurve?: number | null | undefined;
}

/** A Mobject with no points: build its path with `startNewPath`, `addLineTo`,
 * `setPointsAsCorners` and the other path methods (Manim `VMobject`). */
export function VMobject(opts: VMobjectOptions = {}): Mobject {
  const {
    jointType,
    capStyle,
    closeNewPoints: closeNewPointsValue = false,
    preFunctionHandleToAnchorScaleFactor: preFunctionHandleToAnchorScaleFactorValue = 0.01,
    makeSmoothAfterApplyingFunctions: makeSmoothAfterApplyingFunctionsValue = false,
    toleranceForPointEquality: toleranceForPointEqualityValue = 1e-6,
    nPointsPerCubicCurve: nPointsPerCubicCurveValue = 4,
    ...style
  } = opts;
  const closeNewPoints = closeNewPointsValue ?? false;
  const preFunctionHandleToAnchorScaleFactor = preFunctionHandleToAnchorScaleFactorValue ?? 0.01;
  const makeSmoothAfterApplyingFunctions = makeSmoothAfterApplyingFunctionsValue ?? false;
  const toleranceForPointEquality = toleranceForPointEqualityValue ?? 1e-6;
  const nPointsPerCubicCurve = nPointsPerCubicCurveValue ?? 4;
  if (nPointsPerCubicCurve !== 4) {
    wrong("VMobject", `nPointsPerCubicCurve must be 4; got ${String(nPointsPerCubicCurve)}`, "aula draws cubic curves");
  }
  const mob = shape(() => engine.polyline([]), style);
  if (jointType != null) mob.jointType = jointType;
  if (capStyle != null) mob.setCapStyle(capStyle);
  mob.closeNewPoints = closeNewPoints;
  mob.preFunctionHandleToAnchorScaleFactor = preFunctionHandleToAnchorScaleFactor;
  mob.makeSmoothAfterApplyingFunctions = makeSmoothAfterApplyingFunctions;
  mob.toleranceForPointEquality = toleranceForPointEquality;
  return mob;
}

export function VGroup(...items: Mobjects[]): Mobject {
  return wrap(engine.vGroup(mobjects(items)));
}
/** Points of rest arguments: points, or arrays of them nested to any depth. */
export type Points = Point | readonly Points[];

export function flatPoints(items: readonly Points[]): Point[] {
  const out: Point[] = [];
  const walk = (v: Points): void => {
    if (isPoint(v)) out.push(v);
    else for (const x of v) walk(x);
  };
  items.forEach(walk);
  return out;
}

/** An open polyline through `points`: the shapes of `m` use it. A chapter writes
 * `m.VMobject().setPointsAsCorners(points)` (Manim). */
export function polyline(...args: (Points | StyleOptions)[]): Mobject {
  const [items, style] = split<Points, StyleOptions>(args);
  return shape(() => engine.polyline(flatPoints(items)), style ?? {});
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
  numDashes?: number | null | undefined;
  /** The share of the length that the dashes cover. */
  dashedRatio?: number | null | undefined;
  /** Moves the dashes along the path, in periods (dash and gap). */
  dashOffset?: number | null | undefined;
  /** As in Manim, the style of `vmobject` replaces it. */
  color?: Color | null | undefined;
  /** True: the dashes have the same length. False: proportions count curves. */
  equalLengths?: boolean | null | undefined;
}

/** `vmobject` as dashes (Manim `DashedVMobject`), in the style of `vmobject`. */
export function DashedVMobject(vmobject: Mobject, opts: DashedVMobjectOptions = {}): Mobject {
  const {
    numDashes: numDashesValue = 15,
    dashedRatio: dashedRatioValue = 0.5,
    dashOffset: dashOffsetValue = 0,
    equalLengths: equalLengthsValue = true,
  } = opts;
  const numDashes = numDashesValue ?? 15;
  const dashedRatio = dashedRatioValue ?? 0.5;
  const dashOffset = dashOffsetValue ?? 0;
  const equalLengths = equalLengthsValue ?? true;
  if (!Number.isSafeInteger(numDashes) || numDashes < 0) {
    wrong("DashedVMobject", `numDashes must be a whole number; got ${String(numDashes)}`);
  }
  return wrap(engine.dashed(raw(vmobject), numDashes, dashedRatio, dashOffset, equalLengths));
}
/** The options of DecimalNumber and Integer (Manim's keyword arguments). */
/** The options of DecimalNumber and Integer. The face options are those of `Text`: the body
 * role unless the number names another family or role. */
export interface DecimalNumberOptions extends FaceOptions {
  numDecimalPlaces?: number | null | undefined;
  /** A `+` before positive numbers and zero. */
  includeSign?: boolean | null | undefined;
  /** Commas between groups of three digits (default true). */
  groupWithCommas?: boolean | null | undefined;
  /** Plain text after the number, such as `"%"` or `" kg"`. */
  unit?: string | null | undefined;
  /** The edge that stays in place when the value changes (default `m.LEFT`). */
  edgeToFix?: Point | null | undefined;
  fontSize?: number | null | undefined;
  color?: Color | null | undefined;
  /** The stroke width of the glyphs (default 0). */
  strokeWidth?: number | null | undefined;
  /** The fill opacity of the glyphs (default 1). */
  fillOpacity?: number | null | undefined;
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
    ...(o.unit == null ? {} : { unit: o.unit }),
    edgeToFix: o.edgeToFix ?? LEFT,
    fontSize: o.fontSize ?? 48,
    color: o.color ?? ink(),
    face: faceStyle(label, o, "body"),
  };
}

/** A number in its face, the body role by default (Manim `DecimalNumber`): `DecimalNumber(3.14159, { numDecimalPlaces: 3 })`. */
export function DecimalNumber(number = 0, opts: DecimalNumberOptions = {}): DecimalNumberMobject {
  const n = new DecimalNumberMobject(engine.decimalNumber(number, numberSettings("DecimalNumber", opts, 2)));
  return numberStyle(n, opts);
}

/** The stroke width and fill opacity of a number's glyphs; `setValue` keeps them. */
function numberStyle<T extends Mobject>(n: T, o: DecimalNumberOptions): T {
  if (o.strokeWidth != null && o.strokeWidth !== 0) n.setStroke({ width: o.strokeWidth });
  if (o.fillOpacity != null && o.fillOpacity !== 1) n.setFill({ opacity: o.fillOpacity });
  return n;
}
/** A whole number (Manim `Integer`): `DecimalNumber` with no decimal places. */
export function Integer(number = 0, opts: DecimalNumberOptions = {}): IntegerMobject {
  return numberStyle(new IntegerMobject(engine.decimalNumber(number, numberSettings("Integer", opts, 0))), opts);
}

/** Rebuilt by `func` on every frame (Manim `always_redraw`). The objects that `func` makes live
 * for one frame: the engine frees them after it took the result. */
export function alwaysRedraw(func: () => Mobject): Mobject {
  const id = register(() => {
    redraw(func);
  });
  return shape(() => engine.alwaysRedraw(id), {});
}

// --- chapters --------------------------------------------------------------------------

/** The key of the data of a timeline item. Only aula reads it. */
export const ITEM = Symbol("aula.item");

/** The data of a timeline item: its `call` is an Error made at the call that needs a place
 * (a timeline item, `AulaChapter`, `AulaVideo`); the host reads its frames when the chapter
 * runs (`ChapterSlot.frames`). */
export type TimelineItemData =
  | {
      readonly kind: "paragraph";
      readonly call: Error;
      readonly notes: Notes;
      readonly lead: number;
    }
  | { readonly kind: "say"; readonly call: Error; readonly parts: readonly SayPart[] }
  | {
      readonly kind: "embed";
      readonly call: Error;
      readonly note: string;
      /** The file: an imported file, as the call got it. */
      readonly path: Asset;
      readonly image: Asset | undefined | null;
    }
  | {
      readonly kind: "show";
      readonly call: Error;
      readonly note: string;
      readonly move: ((s: Scene) => void) | undefined | null;
      /** The timing text after the note: a share of its `say` (`25%`) or seconds (`3s`). The
       * engine reads it, and stops at the item when it is not a timing or when there is none. */
      readonly timing: string | undefined | null;
    };

/** One item of a chapter timeline: `paragraph(…)`, ``say`text` `` or ``show`note``25%`(move)``. */
export interface TimelineItem {
  readonly [ITEM]: TimelineItemData;
}

/** ``show`note``25%` ``: an open move (no animation yet). Called with its move function, it
 * returns the move: ``show`note``25%`((s) => { … })``. */
export interface OpenMove extends TimelineItem {
  (move: (s: Scene) => void): TimelineItem;
}

/** ``show`note` ``: not an item yet. It takes the timing of the move, a second template right
 * after the note: ``show`note``25%` `` (a share of its `say`) or ``show`note``3s` `` (seconds). */
export interface Untimed {
  (timing: TemplateStringsArray): OpenMove;
}

/** A camera mode: how the picture of a chapter moves while the chapter plays. Each mode is a
 * slow pulse with a fixed period, from rest at the start of the chapter. It depends only on the
 * time since the start of the chapter, not on its length, its moves or its holds. It moves the
 * content; the chrome (the card and the docked heading) does not move.
 *
 * - `"push-in"`: the content grows from 1.00 to 1.04 and back, in 48 seconds.
 * - `"drift"`: the content moves 0.11 units to the right, back, to the left and back, in 64
 *   seconds.
 * - `"breathe"`: the content grows from 1.00 to 1.02 and back, in 32 seconds.
 * - `"off"`: no motion. */
export type CameraMode = "push-in" | "drift" | "breathe" | "off";

/** The fields of `AulaChapter`: one chapter of a project. */
export interface AulaChapterFields {
  /** The id of the chapter: lowercase letters and digits, in words joined by one `-`, unique in
   * its project, and not `title` (the name of the title card). It is the chapter name of the
   * commands. aula never makes or changes an id. */
  id: string;
  /** The `##` heading, spoken first: a ``say`…` ``, like each text that the narrator speaks. The
   * cards show the written text, and the narrator speaks the reading of each `pronounce`. */
  heading: SayTimelineItem;
  /** The one recurring picture that the chapter is built on. */
  metaphor: string;
  /** How the camera moves the picture while the chapter plays. Each chapter chooses one: `"off"` is a
   * choice too. Refer to [Camera modes](https://github.com/lucasavila00/aula/blob/main/docs/agents/chapters.md#camera-modes). */
  camera: CameraMode;
  /** Makes the objects of the chapter and returns its items in time order. aula calls it for
   * each run, and it must return the same items each time. */
  timeline: () => TimelineItem[];
}

/** What `AulaChapter` returns: a plain object with the tag `"AulaChapter"`. */
export interface AulaChapter extends Readonly<Omit<AulaChapterFields, "heading">> {
  /** The kind of the value: aula recognizes a chapter only by this tag (`isAulaChapter`). */
  readonly _tag: "AulaChapter";
  /** The heading as written: the cards, the chapter names and `aula timeline` show it. */
  readonly heading: string;
  /** The parts of the heading's `say`. */
  readonly headingParts: readonly SayPart[];
  /** The call of the heading's `say` (its line). */
  readonly headingCall: Error;
  /** The AulaChapter call: its second frame is the chapter file (`definedAt` in
   * the run helpers). */
  readonly call: Error;
}

/** The fields that a chapter has. */
const CHAPTER_KEYS: readonly (keyof AulaChapterFields)[] = ["id", "heading", "metaphor", "camera", "timeline"];

/** `export default AulaChapter({ heading, metaphor, camera, timeline: () => [ … ] })`: one chapter.
 * Makes no engine call. */
export function AulaChapter(fields: AulaChapterFields): AulaChapter {
  const call = new Error("AulaChapter");
  checkId("AulaChapter", fields.id, call);
  for (const key of Object.keys(fields)) {
    if (!(CHAPTER_KEYS as readonly string[]).includes(key)) {
      fault(`AulaChapter: a chapter has no field ${key}`, `give only ${CHAPTER_KEYS.join(", ")}`);
    }
  }
  if (fields.id === TITLE_ID) {
    throw new AulaError(
      {
        severity: "error",
        code: "id-invalid",
        message: `AulaChapter: the id "${TITLE_ID}" is the name of the title card`,
        hint: "give the chapter another id",
        stack: [],
        related: [],
      },
      call,
    );
  }
  const heading = spokenField("AulaChapter", "heading", fields.heading, call);
  return {
    ...fields,
    _tag: "AulaChapter",
    heading: heading.text,
    headingParts: heading.parts,
    headingCall: heading.call,
    call,
  };
}

/** True when `v` is an object whose `_tag` is `tag`. aula recognizes its values only by the tag:
 * the tag stays in a copy of the value (a spread, `structuredClone`), and a second copy of the
 * engine has the same strings. */
export function hasTag(v: unknown, tag: string): boolean {
  return typeof v === "object" && v != null && Reflect.get(v, "_tag") === tag;
}

/** True for an `AulaChapter`: an object with the tag `"AulaChapter"`. */
export function isAulaChapter(v: unknown): v is AulaChapter {
  return hasTag(v, "AulaChapter");
}

/** The written text, the parts and the call of a `title` or a `heading` (`field`): a `say` (its
 * parts, at its own call). Any other value is an error at the define call `call`. */
export function spokenField(
  name: string,
  field: string,
  value: unknown,
  call: Error,
): { text: string; parts: readonly SayPart[]; call: Error } {
  if (!isSay(value)) {
    throw new AulaError(
      {
        severity: "error",
        code: "api-error",
        message: `${name}: write ${field}: say\`…\`${typeof value === "string" ? ", not a string" : ""}`,
        hint: `${field}: say\`${typeof value === "string" ? value : "text"}\``,
        stack: [],
        related: [],
      },
      call,
    );
  }
  const data = value[ITEM];
  const parts = data.kind === "say" ? data.parts : [];
  return { text: parts.map((p) => p.text).join(""), parts, call: data.call };
}

/** An id: lowercase letters and digits, in words joined by one `-`. */
const ID_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The name of the title card in the commands: no chapter has this id. */
const TITLE_ID = "title";

/** Throws `id-invalid` at the define call `call` when `id` is not lowercase letters and digits,
 * in words joined by one `-`. */
export function checkId(name: string, id: unknown, call: Error): void {
  if (typeof id === "string" && ID_SLUG.test(id)) return;
  throw new AulaError(
    {
      severity: "error",
      code: "id-invalid",
      message:
        id == null
          ? `${name}: the id is required`
          : `${name}: the id ${JSON.stringify(id)} is not lowercase letters and digits, in words joined by one "-"`,
      hint: 'give an id of lowercase letters and digits, in words joined by one "-", for example id: "bank-funding"',
      stack: [],
      related: [],
    },
    call,
  );
}

/** Throws `id-duplicate` at the define call `call` when two of `items` (the ids and the titles
 * of the entries of `field`) have one id. An undefined item is skipped. */
export function checkUnique(
  name: string,
  field: string,
  items: readonly ({ id: string; title: string } | undefined | null)[],
  call: Error,
): void {
  const seen = new Map<string, string>();
  for (const entry of items) {
    if (entry == null) continue;
    const first = seen.get(entry.id);
    if (first != null) {
      throw new AulaError(
        {
          severity: "error",
          code: "id-duplicate",
          message: `${name}: two ${field} have the id ${JSON.stringify(entry.id)}: ${JSON.stringify(first)} and ${JSON.stringify(entry.title)}`,
          hint: "give each one its own id",
          stack: [],
          related: [],
        },
        call,
      );
    }
    seen.set(entry.id, entry.title);
  }
}

/** True while a move runs: an item made then is an error. */
let moving = false;

/** A move (or the card) runs until the scope ends (`using`). At its end, also after an error, no
 * move runs and no object is closed. */
function inMove(): Disposable {
  moving = true;
  return {
    [Symbol.dispose]: () => {
      moving = false;
      closed = new Set();
    },
  };
}

function item(name: string, data: (call: Error) => TimelineItemData): TimelineItem {
  if (moving) {
    fault(
      `${name}: called while a move runs`,
      "items are the entries of the list that timeline returns; a move only changes the picture",
    );
  }
  return { [ITEM]: data(new Error(name)) };
}

/** The options of a paragraph item. */
export interface ParagraphOptions {
  /** The seconds that each move of the paragraph starts before the first word of its `say` (a
   * J-cut): 0 or more. A move never starts before the end of the move before it, or before
   * the card docks: there it starts as early as it can. Only the start moves: the length of
   * the move, the word times and the narration stay the same. The default is 0: each move
   * starts on its first word. */
  lead?: number | null | undefined;
}

/** Starts a paragraph: one narration cue. `notes` is plain data that `aula timeline` prints
 * under the paragraph, and that the rules of the theme read (`theme.ruleSet`, the `paragraph`
 * hook). `options.lead` starts each move of the paragraph a little before its words; a framework
 * sets it (`@beff/aula-method` gives 0.1 s). */
export function paragraph(notes: Notes = {}, options: ParagraphOptions = {}): TimelineItem {
  const lead = options.lead ?? 0;
  return item("paragraph", (call) => ({ kind: "paragraph", call, notes, lead }));
}

/** The mark of a value that `pronounce` made. */
export const PRONOUNCE = Symbol("aula.pronounce");

/** What `pronounce` returns: one written word and its reading. Only a `say` takes it: a `say`
 * item, or a `say` that is the `title` of `AulaVideo` or the `heading` of `AulaChapter`. */
export interface Pronounce {
  readonly [PRONOUNCE]: true;
  readonly written: string;
  readonly reading: Reading;
}

/** ``say`The file is 4 ${pronounce("GB", { say: "gigabytes" })}.` ``: one word that the screen,
 * the word times and `aula timeline` show as `written`, and that the voices say with `reading`
 * (#1132): `say` is text for every provider, and `phonemes` has the phonemes of each provider
 * that reads phonemes (`{ say: "M object", phonemes: { aula: "ˈɛm ˈɒbʤɪkt" } }`). A provider
 * says its phonemes, else the `say`, else the word as written. The written part is one word, and
 * its word time covers all of the reading. Use it only for a word whose reading changes with the
 * context. It goes in a `say`: a `say` item, the `title` of `AulaVideo` or the `heading` of
 * `AulaChapter`. `aula check` gives an error when the written part is not one word, or when a
 * phoneme is not in Kokoro's token table. */
export function pronounce(written: string, reading: Reading): Pronounce {
  const usage = `pronounce("word", ${READING_FORM})`;
  if (typeof written !== "string") fault("pronounce: the written word must be a string", usage);
  const problem = readingProblem(reading);
  if (problem != null) fault(`pronounce: the reading of ${JSON.stringify(written)}: ${problem}`, usage);
  return { [PRONOUNCE]: true, written, reading };
}

/** True for a value that `pronounce` made. */
function isPronounce(v: unknown): v is Pronounce {
  return typeof v === "object" && v != null && PRONOUNCE in v;
}

/** The parts of an item tag's text: each piece of the template, and the written word and the
 * reading of each `pronounce` between them. Every other `${…}` is an error. */
function tagParts(name: string, strings: TemplateStringsArray, values: readonly unknown[]): SayPart[] {
  if (strings.length !== values.length + 1) {
    fault(`${name}: write the text as it is, with no \${…}`, "the text in the source is the text that is spoken");
  }
  const parts: SayPart[] = [];
  strings.forEach((text, i) => {
    if (text == null) {
      fault(`${name}: the text has an invalid escape`, "escape only a backtick, a backslash and ${ with a backslash");
    }
    if (/[\r\n]/.test(text)) {
      fault(`${name}: write the text on one line`, "an item's text stays on the line of its call");
    }
    if (text !== "") parts.push({ text });
    if (i === values.length) return;
    const value = values[i];
    if (!isPronounce(value)) {
      fault(
        `${name}: write the text as it is; a \${…} can only be pronounce(written, reading)`,
        "the text in the source is the text that is spoken",
      );
    }
    const reading = rawReading(value.reading);
    parts.push({ text: value.written, ...(reading != null && { reading }) });
  });
  return parts;
}

/** The text of an item tag (`name` is the tag), as written: one template with no invalid escape
 * and no line break. A `${…}` can only be the value of `pronounce`, and its written word is in
 * the text. Throws a AulaError at the item. A kit's own item tag calls it with the values of its
 * template. */
export function tagText(name: string, strings: TemplateStringsArray, ...values: readonly unknown[]): string {
  return tagParts(name, strings, values)
    .map((p) => p.text)
    .join("");
}

/** The mark of a value that `say` made. */
export const SAY = Symbol("aula.say");

/** What ``say`…` `` returns: an item of the narration, or the `title` of `AulaVideo` or the
 * `heading` of `AulaChapter`. */
export interface SayTimelineItem extends TimelineItem {
  readonly [SAY]: true;
}

/** True for a value that `say` made. */
function isSay(v: unknown): v is SayTimelineItem {
  return typeof v === "object" && v != null && SAY in v;
}

/** ``say`text` ``: the next words of the narration. A `${…}` can only be
 * `pronounce(written, reading)`: ``say`The file is 4 ${pronounce("GB", { say: "gigabytes" })}.` ``.
 * The written text is on the screen where aula shows the text (the cards, for a title or a
 * heading), in the word times and in `aula timeline`, and the narrator speaks the reading. A
 * `say` is an item, the `title` of `AulaVideo` or the `heading` of `AulaChapter`. */
export function say(strings: TemplateStringsArray, ...words: readonly Pronounce[]): SayTimelineItem {
  const parts = tagParts("say", strings, words);
  return { ...item("say", (call) => ({ kind: "say", call, parts })), [SAY]: true };
}

/** ``show`note``timing` ``: a move. The note says what changes on screen. The timing, a
 * second template right after the note, is required: each `show` gives its length. ``25%`` is a
 * share of the `say` above it (0 < N <= 100) and scales with the narration; ``3s`` is seconds
 * (N > 0). There is no default. ``show`note``25%` `` is an open move, ``show`note``25%`((s) =>
 * { … })`` a move, and ``show`note``25%`(() => {})`` a hold. The move starts on the first word
 * of its `say`, or the lead of its paragraph before it, and its parts (each `s.play`, `s.fadeAll` and `s.wait`) split its length in
 * proportion to their Manim lengths, each at least 0.5 seconds. The longer one wins: the picture holds until the `say`
 * ends, or the narration waits until the move ends. */
export function show(strings: TemplateStringsArray): Untimed {
  const note = tagText("show", strings);
  const { call } = item("show", (c) => ({ kind: "show", call: c, note, move: undefined, timing: undefined }))[ITEM];
  /** The item with `timing`: none when the second template is missing (the engine stops there). */
  const timed = (timing: string | undefined | null): OpenMove => {
    const close = (move: (s: Scene) => void): TimelineItem => {
      if (typeof move !== "function")
        fault("show: give the move function after the timing", "show`note``25%`((s) => { … })");
      return { [ITEM]: { kind: "show", call, note, move, timing } };
    };
    return Object.assign(close, { [ITEM]: { kind: "show", call, note, move: undefined, timing } as const });
  };
  function untimed(timing: TemplateStringsArray): OpenMove;
  function untimed(timing: TemplateStringsArray | ((s: Scene) => void)): OpenMove | TimelineItem {
    return typeof timing === "function" ? timed(undefined)(timing) : timed(timingText(timing));
  }
  // `show`note`` in the timeline, with no timing: the engine stops at its item.
  return Object.assign(untimed, { [ITEM]: { kind: "show", call, note, move: undefined, timing: undefined } as const });
}

/** The text of a timing template, as written: a `${…}` stays in it, so the engine names it. */
function timingText(strings: TemplateStringsArray): string {
  return strings.raw.join("${…}");
}

/** The options of ``embed`note`(file, options)``. */
export interface EmbedOptions {
  /** The picture that stays on screen while a sound plays: an imported PNG or JPEG file. Without
   * it, the picture before the clip stays. */
  readonly image?: Asset | null | undefined;
}

/** ``embed`note`(file)``: a prepared clip that plays between two `say` items, while the narration
 * is silent. The note says what the clip shows. `file` is an imported file (`import demo from
 * "./clips/demo.mp4"`): an MP4 (H.264, AAC) or WebM (VP8 or VP9, Opus or Vorbis) video, which fills
 * the picture in 16:9 on the theme background, or a WAV (PCM) or MP3 sound, which plays over the
 * picture that stays (or over `{ image }`, an imported PNG or JPEG file). The clip plays after the
 * `say` above it, and the next `say` starts 0.25 s after it ends: the narration waits for it, and
 * no move runs. Write it after a `say` that ends a sentence. `aula check` gives an error at the
 * line of the `embed` for a file that is too big (50 MB), with a format that aula does not play or
 * a header with no length. */
export function embed(
  strings: TemplateStringsArray,
): (file: Asset, options?: EmbedOptions | null | undefined) => TimelineItem {
  const note = tagText("embed", strings);
  const usage =
    'import tone from "./samples/tone.wav"; import shot from "./samples/tone.png"; embed`note`(tone, { image: shot })';
  return (file, options) => {
    if (!isAsset(file)) {
      const { message, hint } = notAsset("embed", file);
      fault(message, hint);
    }
    const given: unknown = options;
    if (given != null && (typeof given !== "object" || given == null)) {
      fault("embed: the options are an object", usage);
    }
    const unknown = given == null ? undefined : Object.keys(given).find((k) => k !== "image");
    if (unknown != null) fault(`embed: the options have ${JSON.stringify(unknown)}; the only option is image`, usage);
    const image: unknown = options?.image;
    if (image != null && !isAsset(image)) {
      const { message, hint } = notAsset("embed image", image);
      fault(message, hint);
    }
    return item("embed", (call) => ({ kind: "embed", call, note, path: file, image }));
  };
}

/** The heading cue that a card draws: the input of the hook of the chapter card. */
export interface Heading {
  /** The heading of the chapter, or the project title on the title card. */
  readonly title: string;
  /** The number of the chapter, from 1, or 0 for the title card. */
  readonly chapter: number;
  /** The number of chapters, without the title card. */
  readonly count: number;
  /** The complete theme of the video. */
  readonly theme: Theme;
  /** Seconds from the chapter start where the speech of the heading starts, on the frame grid. */
  readonly start: number;
  /** Seconds from the chapter start where the speech of the heading ends, on the frame grid. */
  readonly end: number;
  /** Makes `mobjects` the chrome of the chapter: the card and the docked heading. `s.fadeAll`,
   * `s.clear` and `s.getTopLevelMobjects()` leave the chrome, and the reading
   * checks skip it. The overlap checks see it as ordinary text. The camera of the camera mode does
   * not move it. Each call replaces the list. */
  chrome(...mobjects: Mobject[]): void;
}

/** The notice of a theme (`theme.picture.notice`): its text, or `false` for no notice. */
export type Notice = string | { readonly text: string } | false;

/** The height of the notice band, in frame units: the part of the frame at its bottom edge that
 * holds the notice of a video that has one. The content stays above it. */
const NOTICE_BAND = 0.4;

/** The share of the height of the frame that the notice band takes. */
export const NOTICE_BAND_SHARE = NOTICE_BAND / FRAME_HEIGHT;

/** The text of `notice`, or undefined for no notice. */
export function noticeText(notice: Notice): string | undefined | null {
  if (notice === false) return undefined;
  return typeof notice === "string" ? notice : notice.text;
}

/** The height of the notice band of a video with the theme `theme`, in frame units: 0 for a
 * theme with no notice. */
export const noticeBand = (theme: Theme): number => (noticeText(theme.picture.notice) == null ? 0 : NOTICE_BAND);

/** The chapter card: it plays while the heading is spoken and leaves the docked heading. aula
 * calls it at the start of each chapter, and on the title card, when the chapter is drawn (not
 * when it is only read). The default is `m.card`; a kit, a series or a video gives its own in
 * `theme.picture.card`. */
export type Card = (s: Scene, heading: Heading) => void;

/** The scene of a move, as `self` in a Manim `construct`: the picture calls. */
export class Scene {
  readonly #raw: RawChapter;
  readonly #slot: ChapterSlot;
  /** The place of every call, when the scene is not a chapter's (the card). */
  readonly #at: Location | undefined | null;
  readonly #warnings: Diagnostic[] = [];
  /** The scene updaters and their callback ids (Manim `Scene.updaters`). */
  readonly #updaters: { func: (dt: number) => void; id: number }[] = [];
  /** The rules of the order pass: their `play` hooks after each animation. */
  readonly #rules: OrderRules | undefined | null;

  private constructor(
    handle: RawChapter,
    slot: ChapterSlot,
    at?: Location | null | undefined,
    rules?: OrderRules | null | undefined,
  ) {
    this.#raw = handle;
    this.#slot = slot;
    this.#at = at;
    this.#rules = rules;
  }

  /** The scene of a move of the chapter `handle`. Only aula makes a scene.
   * @internal */
  static of(
    handle: RawChapter,
    slot: ChapterSlot,
    at?: Location | null | undefined,
    rules?: OrderRules | null | undefined,
  ): Scene {
    return new Scene(handle, slot, at, rules);
  }

  /** The place of the calling line: the first frame in the chapter file. */
  #place(): Location {
    return this.#at ?? placeIn(new Error("place"), this.#slot);
  }

  /** A part of a move starts: from now on, the move code does not read or change the objects
   * on the real clock. */
  #part(): void {
    closed = new Set(this.#raw.closed());
  }

  /** Plays animations together (Manim `self.play`) until the longest ends. `rateFunc` and
   * `lagRatio` replace the values of every animation, as in Manim. In a move, the play is one
   * part of the move, and `runTime` (or its longest animation) is its Manim length: the parts
   * split the length of the move in proportion to their Manim lengths. `runTime` replaces the
   * run time of every animation; outside a move (the card), it is seconds. */
  play(
    ...args: (
      | Animations
      | {
          runTime?: number | null | undefined;
          rateFunc?: RateFunc | null | undefined;
          lagRatio?: number | null | undefined;
        }
    )[]
  ): void {
    const at = this.#place();
    const [items, o = {}] = split<
      Animations,
      {
        runTime?: number | null | undefined;
        rateFunc?: RateFunc | null | undefined;
        lagRatio?: number | null | undefined;
      }
    >(args);
    for (const a of animationList(items)) {
      if (o?.rateFunc != null) a.setRateFunc(o.rateFunc);
      if (o?.lagRatio != null) a.setLagRatio(o.lagRatio);
    }
    const list = animations("s.play", items);
    this.#part();
    this.#raw.play(at, list, o?.runTime == null ? undefined : o?.runTime);
    this.#rules?.play(at);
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
  /** Holds the picture (Manim `self.wait`) for `duration` seconds, 1 by default. In a move, it is
   * one part of the move, and `duration` is its Manim length. `frozenFrame` has no effect: the
   * updaters run on every frame. */
  wait(duration?: number | null | undefined, _opts: { frozenFrame?: boolean | null | undefined } = {}): void {
    const at = this.#place();
    this.#part();
    this.#raw.wait(at, duration == null ? undefined : duration);
  }
  /** `wait(duration)` (Manim `pause`). */
  pause(duration?: number | null | undefined): void {
    const at = this.#place();
    this.#part();
    this.#raw.wait(at, duration == null ? undefined : duration);
  }
  /** The objects on the stage, without the docked heading, that no other object on the stage
   * holds (Manim `get_top_level_mobjects`). */
  getTopLevelMobjects(): Mobject[] {
    const all = this.#raw.mobjects().map(wrapListed);
    const families = all.map((m) => m.getFamily());
    return all.filter((m) => families.filter((f) => f.includes(m)).length === 1);
  }
  /** Every object on the stage and all their members (Manim `get_mobject_family_members`). */
  getMobjectFamilyMembers(): Mobject[] {
    return [...new Set(this.#raw.mobjects().flatMap((m) => wrapListed(m).getFamily()))];
  }
  /** The values of the attributes `keys` (Manim `get_attrs`). */
  getAttrs(...keys: string[]): unknown[] {
    return keys.map((k): unknown => Reflect.get(this, k));
  }
  /** Runs the updaters of the objects on the stage now (Manim `update_mobjects`). */
  updateMobjects(dt: number): void {
    for (const m of this.#raw.mobjects()) wrapListed(m).update(dt);
  }
  /** Runs the scene updaters now (Manim `update_self`). */
  updateSelf(dt: number): void {
    for (const u of this.#updaters.slice()) u.func(dt);
  }
  /** True when a scene updater or an updater that takes `dt` is on the stage (Manim
   * `should_update_mobjects`). */
  shouldUpdateMobjects(): boolean {
    return this.#updaters.length > 0 || this.getMobjectFamilyMembers().some((m) => m.hasTimeBasedUpdater());
  }
  /** Runs `func(dt)` on every frame, after the updaters of the objects (Manim
   * `Scene.add_updater`). */
  addUpdater(func: (dt: number) => void): void {
    const id = register((dt: number) => {
      func(dt);
    });
    this.#updaters.push({ func, id });
    this.#raw.addUpdater(id);
  }
  /** Removes the scene updater `func` (Manim `Scene.remove_updater`). */
  removeUpdater(func: (dt: number) => void): void {
    for (const u of this.#updaters.filter((x) => x.func === func)) this.#raw.removeUpdater(u.id);
    this.#updaters.splice(0, this.#updaters.length, ...this.#updaters.filter((x) => x.func !== func));
  }
  /** `newMobject` takes the place of `oldMobject` on the stage, or inside the object that holds
   * it (Manim `replace`). `oldMobject` that is not on the stage is an error. */
  replace(oldMobject: Mobject, newMobject: Mobject): void {
    this.#raw.replace(raw(oldMobject), raw(newMobject));
  }
  /** Removes every object except the docked heading now, with no animation (Manim `clear`). */
  clear(): void {
    this.#raw.clear();
  }
  /** Adds the mobjects and keeps them in front: each later `add` moves them back to the front
   * (Manim `add_foreground_mobjects`). */
  addForegroundMobjects(...items: Mobjects[]): void {
    this.#raw.addForeground(mobjects(items));
  }
  /** `addForegroundMobjects(mobject)` (Manim `add_foreground_mobject`). */
  addForegroundMobject(mobject: Mobject): void {
    this.addForegroundMobjects(mobject);
  }
  /** The mobjects are no longer kept in front; they stay on the stage (Manim
   * `remove_foreground_mobjects`). */
  removeForegroundMobjects(...items: Mobjects[]): void {
    this.#raw.removeForeground(mobjects(items));
  }
  /** `removeForegroundMobjects(mobject)` (Manim `remove_foreground_mobject`). */
  removeForegroundMobject(mobject: Mobject): void {
    this.removeForegroundMobjects(mobject);
  }
  /** Fades everything except the docked heading and `keep` (a new canvas). In a move, the fade
   * is one part of the move. */
  fadeAll(opts: { keep?: Mobjects | null | undefined } = {}): void {
    const at = this.#place();
    const keep = mobjects([opts.keep ?? []]);
    this.#part();
    this.#raw.fadeAll(at, keep);
    this.#rules?.play(at);
  }
  /** A finding of a component on the picture: a warning with stable `code` and `message`, at the
   * calling line or at `at`, for what only the code of the component knows. `aula check` reports
   * it. Assert on `code` in tests, never on `message`. A style rule is a rule of the theme
   * (`theme.ruleSet`), not a call of `warn`. */
  warn(code: string, message: string, at?: Location | null | undefined): void {
    const location = at ?? this.#place();
    this.#warnings.push({ severity: "warning", code, message, location, stack: [], related: [] });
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

/** The place of `call` in the chapter file: its first frame in that file. */
function placeIn(call: Error, slot: ChapterSlot): Location {
  const frame = slot.frames(call).find((f) => f.file === slot.source);
  return { file: slot.file, line: frame?.line ?? 0, col: frame?.col ?? 0 };
}

/** Where a chapter runs: its number (from 1, 0 for the title card), the number of chapters of
 * the project, its file (the project file for the title card), how the host reads the frames of
 * a call, and how it finds the files of the calls. `projectSlot` (run.ts) makes it. */
export interface ChapterSlot {
  number: number;
  count: number;
  /** The chapter file as the frames name it. */
  source: string;
  /** The chapter file as diagnostics name it. */
  file: string;
  /** The frames of an error (`Host.frames`). */
  frames(error: Error): readonly StackFrame[];
  /** The project lexicon in the engine's form. */
  lexicon: readonly LexiconEntry[];
  /** The file of `file` (an asset) that `use` takes at the call `used`, or the error at the line
   * of the call (`resolveAsset`). */
  asset(file: unknown, used: Error, use: AssetUse): ResolvedAsset | Diagnostic;
  /** The name of the file of `file` from the root of the run (`assetName`). */
  assetName(file: unknown): string;
}

/** What the engine gets for an `embed`: the paths of the clip and of its image from the root of
 * the run, the kind and the length of the clip, and the problems of its files (at the line of the
 * `embed`). With a problem, the clip is a sound of no length, as the engine takes a clip that
 * cannot play. */
function clipFile(
  slot: ChapterSlot,
  call: Error,
  file: Asset,
  image: Asset | undefined | null,
): { path: string; image: string | undefined | null; file: Result<ClipFile, string>; problems: Diagnostic[] } {
  const failed = (d: Diagnostic) => ({
    path: slot.assetName(file),
    image: image == null ? undefined : slot.assetName(image),
    file: { tag: "ok", val: { kind: "sound", seconds: 0 } } as const,
    problems: [d],
  });
  const main = slot.asset(file, call, "embed");
  if (isDiagnostic(main)) {
    if (main.code === "asset-kind" && /\.(png|jpe?g)$/i.test(slot.assetName(file))) {
      return failed({ ...main, hint: "a picture goes with a sound: embed`note`(sound, { image: picture })" });
    }
    return failed(main);
  }
  const quoted = JSON.stringify(main.path);
  const probed = probeMedia(main);
  if (typeof probed === "string") return failed(main.fail("asset-file", `embed: ${quoted} ${probed}`));
  if (probed.kind === "image") {
    return failed(
      main.fail(
        "asset-kind",
        `embed: ${quoted} is a picture, and a picture goes with a sound: embed\`note\`(sound, { image: picture })`,
      ),
    );
  }
  let picture: string | undefined | null;
  if (image != null) {
    if (probed.kind === "video") {
      return failed(
        main.fail("asset-kind", `embed: ${quoted} is a video, which has its own picture: leave out { image }`),
      );
    }
    const found = slot.asset(image, call, "embed image");
    if (isDiagnostic(found)) return failed(found);
    const shown = probeMedia(found);
    if (typeof shown === "string")
      return failed(found.fail("asset-file", `embed: ${JSON.stringify(found.path)} ${shown}`));
    if (shown.kind !== "image") {
      return failed(
        found.fail("asset-kind", `embed: the image ${JSON.stringify(found.path)} is not a PNG or JPEG file`),
      );
    }
    picture = found.path;
  }
  return {
    path: main.path,
    image: picture,
    file: { tag: "ok", val: { kind: probed.kind, seconds: probed.seconds } },
    problems: [],
  };
}

// The frames of this module are never the line of a use of a file.
ownModule(new Error("engine.ts"));

/** The chapter that runs: where `m.Image` finds its file. */
let placing: ChapterSlot | undefined | null;

/** `slot` is the chapter that runs until the scope ends (`using`); then the chapter before it is
 * again, also after an error. */
function placed(slot: ChapterSlot): Disposable {
  const before = placing;
  placing = slot;
  return {
    [Symbol.dispose]: () => {
      placing = before;
    },
  };
}

/** The items of a chapter timeline: a new call of its `timeline`, with the seed of `shuffle` at its start. */
function timelineOf(chapter: AulaChapter, slot: ChapterSlot): TimelineItemData[] {
  freshSeed();
  using chapterSlot = placed(slot);
  return chapter.timeline().map((r) => r[ITEM]);
}

/** The notes in the engine's form: each key with its values, in the record's order. */
function noteList(notes: Notes): { key: string; values: string[] }[] {
  return Object.entries(notes).map(([key, v]) => ({ key, values: typeof v === "string" ? [v] : [...v] }));
}

/** Gives the items to the engine in order; with a scene, it runs each move after its `show`. */
function write(
  handle: RawChapter,
  chapter: AulaChapter,
  items: readonly TimelineItemData[],
  slot: ChapterSlot,
  scene?: Scene | null | undefined,
  card?: (() => void) | null | undefined,
  paragraphEnd?: ((index: number) => void) | null | undefined,
): Diagnostic[] {
  using chapterSlot = placed(slot);
  const problems: Diagnostic[] = [];
  handle.lexicon([...slot.lexicon]);
  // A chapter of plain JavaScript can leave out `camera`, or give another value: the engine
  // says so, with the list of the modes.
  const camera: unknown = chapter.camera;
  const cameraText = camera == null || typeof camera === "string" ? camera : JSON.stringify(camera);
  handle.header(
    placeIn(chapter.headingCall, slot),
    [...chapter.headingParts],
    chapter.metaphor,
    cameraText == null ? undefined : cameraText,
  );
  card?.();
  let paragraphs = 0;
  for (const r of items) {
    const at = placeIn(r.call, slot);
    if (r.kind === "paragraph") {
      if (paragraphs > 0) paragraphEnd?.(paragraphs - 1);
      paragraphs += 1;
      handle.paragraph(at, noteList(r.notes), r.lead);
    } else if (r.kind === "say") {
      handle.say(at, [...r.parts]);
    } else if (r.kind === "embed") {
      const clip = clipFile(slot, r.call, r.path, r.image);
      problems.push(...clip.problems);
      handle.embed(at, r.note, clip.path, clip.image == null ? undefined : clip.image, clip.file);
    } else if (r.move == null) {
      handle.open(at, r.note, r.timing == null ? undefined : r.timing);
    } else {
      handle.show(at, r.note, r.timing == null ? undefined : r.timing);
      if (scene != null) {
        using move = inMove();
        r.move(scene);
      }
    }
  }
  if (paragraphs > 0) paragraphEnd?.(paragraphs - 1);
  return problems;
}

/** The facts of a chapter for its rules: its text (of the text pass), its number and count, and
 * `exists`. */
function chapterFacts(text: RawChapterText, slot: ChapterSlot, exists: (path: string) => boolean): ChapterFacts {
  return { ...text, number: slot.number, count: slot.count, exists };
}

/** The facts of paragraph `index` of `text`, with the notes of its item. */
function paragraphFacts(
  items: readonly TimelineItemData[],
  text: RawChapterText,
  index: number,
): ParagraphFacts | undefined | null {
  const p = text.paragraphs[index];
  const r = items.filter((each) => each.kind === "paragraph")[index];
  if (p == null || r?.kind !== "paragraph") return undefined;
  return { ...p, index, notes: r.notes };
}

/** Plays the card of the theme of `heading` for the heading cue of `handle` on its own scene, at
 * place `at`. Gives the scene: its warnings are the card's findings. The notice of the theme
 * (`theme.picture.notice`) is on the stage before the card, in the notice band, and is chrome
 * with what the card names and the notice besides: every frame draws it, also without the
 * chrome (#1344). */
function playCard(
  handle: RawChapter,
  slot: ChapterSlot,
  at: Location,
  heading: Pick<Heading, "title" | "chapter" | "count" | "theme">,
  rules?: OrderRules | null | undefined,
): Scene {
  const scene = Scene.of(handle, slot, at, rules);
  const [start, end] = handle.headingCue();
  using move = inMove();
  using chapterSlot = placed(slot);
  const { picture } = heading.theme;
  const text = noticeText(picture.notice);
  const notice =
    text == null
      ? []
      : [
          Text(text, { fontSize: picture.numberSize, color: picture.docked })
            .toEdge(LEFT, { buff: 0.35 })
            .setY(noticeBand(heading.theme) / 2 - FRAME_HEIGHT / 2),
        ];
  const chrome = (...items: Mobject[]): void => {
    handle.chrome(mobjects([...notice, ...items]));
  };
  if (notice.length > 0) {
    scene.add(...notice);
    handle.notice(mobjects(notice));
    chrome();
  }
  heading.theme.picture.card(scene, { ...heading, start, end, chrome });
  return scene;
}

/** The text of `items`: a text-only engine chapter, finished. */
function textOf(
  chapter: AulaChapter,
  items: readonly TimelineItemData[],
  slot: ChapterSlot,
): { text: RawChapterText; problems: Diagnostic[] } {
  const handle = ofRun(engine.Chapter.textPass(slot.number, slot.count + 1));
  const files = write(handle, chapter, items, slot);
  handle.finish();
  return { text: handle.text(), problems: [...files, ...handle.problems()] };
}

/** Reads a chapter: calls `timeline` and no move. It gives the text and the text problems; the
 * rules of the theme run only in `checkTimeline` and `drawTimeline`. A chapter error is thrown (a AulaError, a WIT
 * `result` error or the JS error). */
export function readTimeline(
  chapter: AulaChapter,
  slot: ChapterSlot,
): { text: RawChapterText; diagnostics: Diagnostic[] } {
  const items = timelineOf(chapter, slot);
  const { text, problems } = textOf(chapter, items, slot);
  return { text, diagnostics: problems };
}

/** Checks a chapter (`aula check`): calls `timeline`, then each move in list order, with no clock
 * and no narration. Each animation jumps to its end, and the rules of the theme
 * (`theme.ruleSet`) see the stage after it, each paragraph after its last move (with `exists`,
 * `Host.exists`) and the chapter at its end. A chapter error is thrown (a AulaError, a WIT
 * `result` error or the JS error). */
export function checkTimeline(
  chapter: AulaChapter,
  theme: Theme,
  slot: ChapterSlot,
  exists: (path: string) => boolean,
): { diagnostics: Diagnostic[] } {
  const items = timelineOf(chapter, slot);
  const { text } = textOf(chapter, items, slot);
  const handle = ofRun(engine.Chapter.orderPass(slot.number, slot.count + 1, theme.picture.background));
  const rules = new OrderRules(theme.ruleSet, handle, text.place);
  const scene = Scene.of(handle, slot, undefined, rules);
  const heading = { title: chapter.heading, chapter: slot.number, count: slot.count, theme };
  const facts = chapterFacts(text, slot, exists);
  let cardScene: Scene | undefined | null;
  const files = write(
    handle,
    chapter,
    items,
    slot,
    scene,
    () => {
      cardScene = playCard(handle, slot, placeIn(chapter.call, slot), heading, rules);
    },
    (index) => {
      const p = paragraphFacts(items, text, index);
      if (p != null) rules.paragraph(p, facts);
    },
  );
  handle.finish();
  rules.chapter(facts);
  return {
    diagnostics: [
      ...files,
      ...handle.problems(),
      ...reportOf(handle, theme.page.slides),
      ...(cardScene?.warnings ?? []),
      ...scene.warnings,
      ...rules.findings,
    ],
  };
}

/** Checks chapter 0: the card of the project `title`, with no clock. `slot` is the slot of the
 * project file, and `at` the place of its `AulaVideo` call. */
export function checkTitleCard(
  title: string,
  theme: Theme,
  slot: ChapterSlot,
  at: Location,
): { diagnostics: Diagnostic[] } {
  freshSeed();
  const handle = ofRun(engine.Chapter.orderPass(0, slot.count + 1, theme.picture.background));
  const rules = new OrderRules(theme.ruleSet, handle, at);
  const scene = playCard(handle, slot, at, { title, chapter: 0, count: slot.count, theme }, rules);
  handle.finish();
  return { diagnostics: [...reportOf(handle, theme.page.slides), ...scene.warnings, ...rules.findings] };
}

/** How a chapter is drawn against a narration. */
export interface Drawing {
  /** The narration. */
  narration: Narration;
  /** Draw no frames: only the clock, the waits and the narration on the clock of the picture. */
  lint: boolean;
  /** The number of chapters with the title card. */
  count: number;
  /** Leave out the linear keyframes that a player interpolates to within a small error. */
  prune: boolean;
  /** Keep every look and every key, and take no description of an animation. */
  oracle: boolean;
}

/** A drawn chapter: its problems and its scene, on the narration clock. */
export interface ChapterRun {
  /** Text problems that did not stop the chapter, and the findings of the rules of the theme on
   * the narrator's clock (`timedMove`, `timedChapter`). The rules of the picture are
   * `checkChapter`'s. */
  diagnostics: Diagnostic[];
  /** The scene (crates/aula-scene): the bytes that the sampler reads. */
  scene: Uint8Array;
  frames: number;
  chapterSeconds: number;
  /** Each wait of the narration: `samples` of silence before audio sample `sample`, while a
   * move that is longer than its `say` ends. The audio of the chapter has them
   * (`aula-voice`'s `withWaits`). */
  waits: NarrationWait[];
  /** Each clip of an `embed` that plays, in order: its file, and the audio sample where it
   * starts on the clock of the picture, in its wait (so inside the audio with the waits). */
  embeds: PlayedEmbed[];
  /** The frame where each move (each `show` and `open`) starts, in timeline order, from the chapter
   * start: the first word of its `say`, less the lead of its paragraph, or later when the
   * move before it or the card ends later. */
  moves: number[];
  /** The narration on the clock of the picture: each cue and word after a wait comes later by
   * the wait. */
  narration: Narration;
  /** The pace of the chapter on the narrator's clock (#811): undefined for the title card and
   * for a narration that the narrator did not count (an estimate). */
  pace: Pace | undefined | null;
}

/** The engine's findings, without `slide-empty` (#1262) when the theme turns the slides off
 * (`page.slides: false`): the engine does not know the theme, so it gives the finding and
 * this drops it. */
const reportOf = (handle: RawChapter, slides: boolean): Diagnostic[] =>
  slides ? [...handle.report()] : handle.report().filter((d) => d.code !== "slide-empty");

function finished(
  handle: RawChapter,
  theme: Pick<Theme, "page" | "ruleSet">,
  files: readonly Diagnostic[],
  chapter?: ChapterFacts | null | undefined,
): ChapterRun {
  handle.finish();
  const pace = handle.pace();
  const timed =
    theme.ruleSet.length === 0
      ? []
      : timedFindings(
          theme.ruleSet,
          handle.timedMoves(),
          chapter == null ? undefined : { ...chapter, pace, timed: handle.timedParagraphs() },
        );
  return {
    diagnostics: [...files, ...handle.problems(), ...reportOf(handle, theme.page.slides), ...timed],
    scene: handle.sceneBytes(),
    frames: handle.frames(),
    chapterSeconds: handle.chapterSeconds(),
    waits: handle.waits(),
    embeds: handle.played(),
    moves: [...handle.moveStarts()],
    narration: handle.narration(),
    pace,
  };
}

/** Draws a chapter on the narration clock: calls `timeline`, then each move once, in list order,
 * from the first word of its `say` to its end (or for its own length), with its parts sharing
 * that time. An open move holds the picture. When a move is longer than its `say`, the
 * narration waits. A chapter error is thrown (a AulaError, a WIT `result` error or the JS
 * error). */
export function drawTimeline(chapter: AulaChapter, theme: Theme, slot: ChapterSlot, drawing: Drawing): ChapterRun {
  const items = timelineOf(chapter, slot);
  const handle = ofRun(
    engine.Chapter.render(
      drawing.narration,
      theme.picture.background,
      slot.number,
      drawing.count,
      drawing.lint,
      drawing.prune,
      drawing.oracle,
    ),
  );
  const scene = Scene.of(handle, slot);
  const heading = { title: chapter.heading, chapter: slot.number, count: slot.count, theme };
  const files = write(handle, chapter, items, slot, scene, () => {
    playCard(handle, slot, placeIn(chapter.call, slot), heading);
  });
  return finished(
    handle,
    theme,
    files,
    chapterFacts(handle.text(), slot, () => true),
  );
}

/** Draws chapter 0: the card of the project `title` while the title is spoken. `slot` is the
 * slot of the project file, and `at` the place of its `AulaVideo` call. */
export function drawTitle(title: string, theme: Theme, slot: ChapterSlot, at: Location, drawing: Drawing): ChapterRun {
  freshSeed();
  const handle = ofRun(
    engine.Chapter.render(
      drawing.narration,
      theme.picture.background,
      0,
      drawing.count,
      drawing.lint,
      drawing.prune,
      drawing.oracle,
    ),
  );
  playCard(handle, slot, at, { title, chapter: 0, count: slot.count, theme });
  return finished(handle, theme, [], undefined);
}

/** One leaf of one frame of a scene, in frame units, y up. */
export interface Leaf {
  /** Anchors and handles. */
  points: Point[];
  /** Fill colour: red, green, blue, each 0..=1. */
  fill: [number, number, number];
  /** Fill opacity, 0..=1. */
  fillOpacity: number;
  /** Stroke colour: red, green, blue, each 0..=1. */
  stroke: [number, number, number];
  /** Stroke opacity, 0..=1. */
  strokeOpacity: number;
  /** Stroke width in Manim units (1 = 0.01 frame units). */
  strokeWidth: number;
  /** The path is closed. */
  closed: boolean;
}

/** A drawn scene: its bytes, its frame count and the leaves of each frame. */
export interface SceneRun {
  scene: Uint8Array;
  frames: number;
  trace: Leaf[][];
}

/** Draws `draw` as a Manim construct. `s.play` and `s.wait` run from t = 0 at 60 frames a
 * second, on a black background. There is no project, no narration and no heading. `slot` is
 * the slot of the run (`renderScene` in run.ts makes it): its host finds the files of
 * `m.Image`. */
export function drawScene(draw: (s: Scene) => void, slot: ChapterSlot): SceneRun {
  const handle = engine.Chapter.scene();
  draw(Scene.of(handle, slot));
  handle.finish();
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- aula wrote this trace in this run: the handle is this scene's, made above, and no caller can give a trace
  const leaves = JSON.parse(handle.trace()) as Leaf[][];
  return { scene: handle.sceneBytes(), frames: handle.frames(), trace: leaves };
}
