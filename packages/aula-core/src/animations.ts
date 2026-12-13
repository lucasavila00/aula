// Manim CE's animations (the modules `manim.animation.*`) with CE's names, signatures and
// defaults. Most run in the engine (`engineAnimation`). The others run in JavaScript, as
// subclasses of `Animation` that override `interpolateMobject` or `interpolateSubmobject`,
// exactly as in CE: the engine plays them with its clock (WIT `driven`).
import { engine } from "./load.ts";
import type { Animation as RawAnimation } from "./generated/interfaces/aula-engine-engine.js";
import {
  Animation,
  type AnimationOptions,
  type Animations,
  type BoundMethod,
  DecimalNumberMobject,
  DEGREES,
  type EngineDefaults,
  FRAME_HEIGHT,
  FRAME_WIDTH,
  type MathTexMobject,
  METHOD_FUNC,
  METHOD_SELF,
  Mobject,
  ORIGIN,
  PI,
  PURE_YELLOW,
  type PathFunc,
  type RateFunc,
  RIGHT,
  SMALL_BUFF,
  type Scene,
  TAU,
  UP,
  VGroup,
  ink,
  animationList,
  circleFrames,
  animations,
  doubleSmooth,
  engineAnimation,
  isDriven,
  linear,
  norm,
  raw,
  rawRate,
  smooth,
  split,
  sub,
  thereAndBack,
  wrong,
} from "./engine.ts";
import type { Color, Point } from "./generated/interfaces/aula-engine-types.js";
import { BLUE_B, BLUE_D, BLUE_E, GREY, GREY_BROWN } from "./colors-palette.ts";
import { Circle, Dot, Line, Rectangle } from "./geometry.ts";
import { squishRateFunc, wiggle } from "./rates.ts";
import { register } from "./host.ts";

// --- helpers ----------------------------------------------------------------------------

/** Manim's `interpolate`. */
function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Manim's `inverse_interpolate`. */
function unmix(a: number, b: number, v: number): number {
  return (v - a) / (b - a);
}

/** The family members with points (Manim `family_members_with_points`). */
function withPoints(m: Mobject): Mobject[] {
  return m.getFamily().filter((f) => f.hasPoints());
}

/** One cubic curve: `[anchor, handle, handle, anchor]`. */
type Cubic = [Point, Point, Point, Point];

function lerpPoint(p: Point, r: Point, t: number): Point {
  return [p[0] + (r[0] - p[0]) * t, p[1] + (r[1] - p[1]) * t];
}

/** The part of cubic `q` from `a` to `b`. Uses the engine's one cubic split. Keeps the
 * old curve count with point-curve padding (do not swap for `path.partial`). */
function partialCubic(q: Cubic, a: number, b: number): Cubic {
  const part = engine.cubicPartial([...q], a, b);
  return [part[0] ?? q[0], part[1] ?? q[1], part[2] ?? q[2], part[3] ?? q[3]];
}

/** Sets the own points of `mob` to the part of the points of `start` from proportion `a` to
 * `b`, by curves, as Manim's `pointwise_become_partial`. The number of curves stays. */
function becomePartial(mob: Mobject, start: Mobject, a: number, b: number): void {
  const points = start.getPoints();
  const n = Math.floor(points.length / 4);
  if (n === 0) return;
  if (a <= 0 && b >= 1) {
    mob.setPoints(points);
    return;
  }
  const curve = (i: number): Cubic => {
    const at = (k: number): Point => points[4 * i + k] ?? ORIGIN;
    return [at(0), at(1), at(2), at(3)];
  };
  const at = (x: number): [number, number] => {
    if (x >= 1) return [n - 1, 1];
    if (x <= 0) return [0, 0];
    const i = Math.floor(x * n);
    return [i, x * n - i];
  };
  const [li, lr] = at(a);
  const [ui, ur] = at(b);
  const curves: Cubic[] = [];
  if (li === ui) {
    curves.push(partialCubic(curve(li), lr, ur));
  } else {
    curves.push(partialCubic(curve(li), lr, 1));
    for (let i = li + 1; i < ui; i++) curves.push(curve(i));
    curves.push(partialCubic(curve(ui), 0, ur));
  }
  const first = curves[0]?.[0] ?? ORIGIN;
  const last = curves.at(-1)?.[3] ?? ORIGIN;
  const before = Array.from({ length: li }, () => [first, first, first, first]);
  const after = Array.from({ length: n - li - curves.length }, () => [last, last, last, last]);
  mob.setPoints([...before, ...curves, ...after].flat());
}

/** Reverses the order of the submobjects, in the whole family (Manim `invert(recursive=True)`). */
function invert(m: Mobject): void {
  const children = m.submobjects;
  if (children.length === 0) return;
  m.remove(...children);
  m.add(...children.toReversed());
  for (const c of children) invert(c);
}

/** The mean of the points of the family (Manim `get_center_of_mass`). */
function centerOfMass(m: Mobject): Point {
  const points = m.getFamily().flatMap((f) => f.getPoints());
  if (points.length === 0) return m.getCenter();
  const sum = points.reduce<Point>((acc, p) => [acc[0] + p[0], acc[1] + p[1]], [0, 0]);
  return [sum[0] / points.length, sum[1] / points.length];
}

/** The center of a point or of a mobject. */
function centerOf(pointOrMobject: Point | Mobject): Point {
  return pointOrMobject instanceof Mobject ? pointOrMobject.getCenter() : pointOrMobject;
}

/** Sets the own points and style of `m` between those of `a` and `b` at `t` (Manim
 * `Mobject.interpolate`). The points blend when `a` and `b` have the same number of points. */
function blend(m: Mobject, a: Mobject, b: Mobject, t: number): void {
  const pa = a.getPoints();
  const pb = b.getPoints();
  if (pa.length === pb.length) m.setPoints(pa.map((p, i) => lerpPoint(p, pb[i] ?? p, t)));
  m.setFill({ opacity: mix(a.getFillOpacity(), b.getFillOpacity(), t) });
  m.setStroke({
    width: mix(a.getStrokeWidth(), b.getStrokeWidth(), t),
    opacity: mix(a.getStrokeOpacity(), b.getStrokeOpacity(), t),
  });
}

// --- Transform ------------------------------------------------------------------------

/** The options of Transform (Manim's keyword arguments). */
export type TransformOptions = AnimationOptions & {
  /** Points move along arcs of this angle, counter-clockwise for a positive angle. */
  pathArc?: number | null | undefined;
  /** Places the points: `(startPoints, endPoints, alpha) => points` (Manim `path_func`). */
  pathFunc?: PathFunc | null | undefined;
  /** The center of the arcs of `pathArc` (Manim `path_arc_centers`), instead of the arc
   * between each start point and end point. */
  pathArcCenters?: Point | null | undefined;
  /** At the end, `targetMobject` takes the place of `mobject` (as `ReplacementTransform`). */
  replaceMobjectWithTargetInScene?: boolean | null | undefined;
};

/** The hooks of a Transform: how `createTarget` and `createStartingMobject` make their mobjects,
 * and what `checkValidityOfInput` checks. */
interface TransformHooks {
  target?: (() => Mobject | null | undefined) | null | undefined;
  start?: (() => Mobject | null | undefined) | null | undefined;
  check?: ((input: unknown) => void) | null | undefined;
}

const transformHooks = new WeakMap<TransformAnimation, TransformHooks>();

/** Manim's `path_along_circles(arc, center)`: each point turns by `arc` about `center` while it
 * moves to its end. */
function pathAlongCircles(arc: number, center: Point): PathFunc {
  const turn = (p: Point, angle: number): Point => {
    const [s, c] = [Math.sin(angle), Math.cos(angle)];
    const d = sub(p, center);
    return [center[0] + d[0] * c - d[1] * s, center[1] + d[0] * s + d[1] * c];
  };
  return (starts, ends, alpha) =>
    starts.map((p, i) => {
      const back = turn(ends[i] ?? p, -arc);
      return turn([mix(p[0], back[0], alpha), mix(p[1], back[1], alpha)], alpha * arc);
    });
}

/** Manim `Transform` and its subclasses: the mobject morphs into a target. Extend it as in
 * Manim: a subclass that overrides `createTarget` morphs into the mobject that it returns,
 * made when the animation begins.
 *
 *   class Grow extends m.TransformAnimation {
 *     override createTarget() {
 *       return this.mobject?.copy().scale(2);
 *     }
 *   }
 *   s.play(new Grow(box)); */
export class TransformAnimation extends Animation {
  /** The mobject to morph into (Manim `target_mobject`). */
  targetMobject: Mobject | undefined | null;
  /** The copy of the target that the morph uses (Manim `target_copy`). */
  targetCopy: Mobject | undefined | null;
  /** The angle of the arcs that points move along (Manim `path_arc`). */
  pathArc = 0;
  /** The function that places the points (Manim `path_func`), when one was given. */
  pathFunc: PathFunc | undefined | null;
  /** True when the target takes the place of the mobject at the end. */
  replaceMobjectWithTargetInScene = false;
  #morph: RawAnimation | undefined | null;

  override begin(): void {
    if (!isDriven(this)) {
      super.begin();
      return;
    }
    const mobject = this.mobject;
    const target = this.createTarget();
    if (mobject == null || target == null) return;
    this.targetMobject = target;
    this.targetCopy = target.copy();
    this.startingMobject = mobject.copy();
    const h = engine.transform(raw(mobject), raw(this.targetCopy));
    const f = this.rateFunc;
    h.setRateFunc(rawRate(this.reverseRateFunction ? (t: number) => f(1 - t) : f));
    h.setLagRatio(this.lagRatio);
    if (this.pathArc !== 0) h.setPathArc(this.pathArc);
    const path = this.pathFunc;
    if (path != null) h.setPathFunc(register((s: Point[], e: Point[], t: number) => path(s, e, t)));
    h.setSuspendUpdating(this.suspendMobjectUpdating);
    h.begin();
    this.#morph = h;
  }
  override interpolate(alpha: number): void {
    if (this.#morph == null) super.interpolate(alpha);
    else this.#morph.interpolate(alpha);
  }
  override finish(): void {
    if (this.#morph == null) super.finish();
    else this.#morph.finish();
  }

  /** The target (Manim `create_target`). */
  createTarget(): Mobject | undefined | null {
    const make = transformHooks.get(this)?.target;
    return make == null ? this.targetMobject : make();
  }
  override createStartingMobject(): Mobject | undefined | null {
    const make = transformHooks.get(this)?.start;
    return make == null ? super.createStartingMobject() : make();
  }
  override getAllMobjects(): Mobject[] {
    return [this.mobject, this.startingMobject, this.targetMobject, this.targetCopy].filter(
      (x): x is Mobject => x != null,
    );
  }
  override cleanUpFromScene(scene: Scene): void {
    super.cleanUpFromScene(scene);
    if (this.replaceMobjectWithTargetInScene && this.mobject != null && this.targetMobject != null) {
      scene.remove(this.mobject);
      scene.add(this.targetMobject);
    }
  }
  /** Checks the input of the animation (Manim `check_validity_of_input`): an error when it is
   * wrong. `MoveToTarget` checks a mobject, `ApplyMethod` a method. */
  checkValidityOfInput(mobject: unknown): void;
  checkValidityOfInput(method: unknown): void;
  checkValidityOfInput(input: unknown): void {
    transformHooks.get(this)?.check?.(input);
  }
  /** Sets `submobject` between `startingSubmobject` and `targetCopy` at `alpha` (Manim
   * `interpolate_submobject`): the points and the style. */
  override interpolateSubmobject(
    submobject: Mobject,
    startingSubmobject: Mobject,
    targetCopy: Mobject | number,
    alpha = 0,
  ): this {
    if (targetCopy instanceof Mobject) blend(submobject, startingSubmobject, targetCopy, alpha);
    return this;
  }
}

/** An engine morph as a TransformAnimation, with its CE fields and hooks. */
function transformOf(
  handle: RawAnimation,
  mobject: Mobject,
  target: Mobject | undefined | null,
  opts: TransformOptions,
  defaults: EngineDefaults,
  hooks: TransformHooks,
): TransformAnimation {
  const {
    pathArcCenters,
    replaceMobjectWithTargetInScene: replaceMobjectWithTargetInSceneValue = false,
    ...rest
  } = opts;
  const replaceMobjectWithTargetInScene = replaceMobjectWithTargetInSceneValue ?? false;
  const o = { ...rest };
  if (pathArcCenters != null) o.pathFunc = pathAlongCircles(o.pathArc ?? 0, pathArcCenters);
  const a = engineAnimation(TransformAnimation, handle, mobject, o, defaults);
  a.targetMobject = target;
  a.pathArc = opts.pathArc ?? 0;
  a.pathFunc = o.pathFunc;
  a.replaceMobjectWithTargetInScene = replaceMobjectWithTargetInScene;
  transformHooks.set(a, hooks);
  return a;
}

/** `mobject` morphs into `targetMobject` (Manim `Transform`). With
 * `replaceMobjectWithTargetInScene`, the target takes its place at the end. */
export function Transform(
  mobject: Mobject,
  targetMobject?: Mobject | null | undefined,
  opts: TransformOptions = {},
): TransformAnimation {
  if (targetMobject == null) {
    return wrong("Transform", "targetMobject is missing", "give the mobject to morph into: Transform(a, b)");
  }
  const make = opts.replaceMobjectWithTargetInScene === true ? engine.replacementTransform : engine.transform;
  return transformOf(make(raw(mobject), raw(targetMobject)), mobject, targetMobject, opts, {}, {});
}
/** `mobject` morphs into `targetMobject`, which then takes its place (Manim
 * `ReplacementTransform`). */
export function ReplacementTransform(
  mobject: Mobject,
  targetMobject: Mobject,
  opts: TransformOptions = {},
): TransformAnimation {
  return Transform(mobject, targetMobject, { ...opts, replaceMobjectWithTargetInScene: true });
}
/** A copy of `mobject` morphs into `targetMobject`, which is added; `mobject` stays (Manim
 * `TransformFromCopy`). */
export function TransformFromCopy(
  mobject: Mobject,
  targetMobject: Mobject,
  opts: TransformOptions = {},
): TransformAnimation {
  return transformOf(engine.transformFromCopy(raw(mobject), raw(targetMobject)), mobject, targetMobject, opts, {}, {});
}
/** `Transform` along a clockwise half circle (Manim `ClockwiseTransform`, `pathArc` -π). */
export function ClockwiseTransform(
  mobject: Mobject,
  targetMobject: Mobject,
  opts: TransformOptions = {},
): TransformAnimation {
  return Transform(mobject, targetMobject, { pathArc: -PI, ...opts });
}
/** `Transform` along a counter-clockwise half circle (Manim `CounterclockwiseTransform`,
 * `pathArc` π). */
export function CounterclockwiseTransform(
  mobject: Mobject,
  targetMobject: Mobject,
  opts: TransformOptions = {},
): TransformAnimation {
  return Transform(mobject, targetMobject, { pathArc: PI, ...opts });
}

function checkTarget(input: unknown): void {
  if (!(input instanceof Mobject)) wrong("MoveToTarget", "the input must be a Mobject");
  else if (!(input.target instanceof Mobject)) wrong("MoveToTarget", "the Mobject has no target");
}

/** Morphs `mobject` into its `target` (Manim `MoveToTarget`): call `generateTarget()` first. */
export function MoveToTarget(mobject: Mobject, opts: TransformOptions = {}): TransformAnimation {
  const handle = engine.moveToTarget(raw(mobject));
  return transformOf(handle, mobject, mobject.target, opts, {}, { check: checkTarget });
}
/** Morphs `mobject` back into the state that `saveState()` kept (Manim `Restore`). */
export function Restore(mobject: Mobject, opts: TransformOptions = {}): TransformAnimation {
  return transformOf(
    engine.restore(raw(mobject)),
    mobject,
    undefined,
    opts,
    {},
    {
      target: () => mobject.copy().restore(),
    },
  );
}

/** A Transform of `mobject` that runs in JavaScript, whose target `target()` makes when it
 * begins (Manim's `ApplyMethod` family). */
function lazy<T extends TransformAnimation>(
  mobject: Mobject,
  target: () => Mobject,
  opts: TransformOptions,
  hooks: TransformHooks,
  Cls: new (mobject?: Mobject | null | undefined, opts?: AnimationOptions | null | undefined) => T,
): T;
function lazy(
  mobject: Mobject,
  target: () => Mobject,
  opts: TransformOptions,
  hooks: TransformHooks | null | undefined,
  Cls: new (mobject?: Mobject | null | undefined, opts?: AnimationOptions | null | undefined) => TransformAnimation,
): TransformAnimation {
  const { pathArcCenters, replaceMobjectWithTargetInScene: _replace, pathArc, pathFunc, ...rest } = opts;
  const a = new Cls(mobject, rest);
  a.pathArc = pathArc ?? 0;
  a.pathFunc = pathArcCenters == null ? pathFunc : pathAlongCircles(pathArc ?? 0, pathArcCenters);
  transformHooks.set(a, { ...hooks, target });
  return a;
}

function checkMethod(label: string, method: unknown): asserts method is BoundMethod {
  if (typeof method !== "function" || !(METHOD_SELF in method)) {
    wrong(label, "method must be a method of a Mobject, such as mob.shift", "write ApplyMethod(mob.shift, m.UP)");
  }
}

/** Calls method `method` (a method of a Mobject, such as `mob.shift`) on a copy of its Mobject
 * with `args`, and morphs the Mobject into the copy (Manim `ApplyMethod`). The copy is made when
 * the animation begins. */
export function ApplyMethod(method: (...args: never[]) => unknown, ...args: unknown[]): TransformAnimation {
  checkMethod("ApplyMethod", method);
  const self = method[METHOD_SELF];
  const f = method[METHOD_FUNC];
  return lazy(
    self,
    () => {
      const target = self.copy();
      Reflect.apply(f, target, args);
      return target;
    },
    {},
    { check: (m) => checkMethod("ApplyMethod", m) },
    TransformAnimation,
  );
}
/** Moves every point through `function` (Manim `ApplyPointwiseFunction`; 3 seconds by default). */
export function ApplyPointwiseFunction(
  func: (p: Point) => Point,
  mobject: Mobject,
  opts: TransformOptions = {},
): TransformAnimation {
  return lazy(mobject, () => mobject.copy().applyFunction(func), { runTime: 3, ...opts }, {}, TransformAnimation);
}
/** Moves the center of the mobject through `function` (Manim `ApplyPointwiseFunctionToCenter`). */
export function ApplyPointwiseFunctionToCenter(
  func: (p: Point) => Point,
  mobject: Mobject,
  opts: TransformOptions = {},
): TransformAnimation {
  return lazy(
    mobject,
    () => mobject.copy().moveTo(func(mobject.getCenter())),
    { runTime: 3, ...opts },
    {},
    TransformAnimation,
  );
}
/** Changes the colour of the mobject (Manim `FadeToColor`). */
export function FadeToColor(mobject: Mobject, color: Color, opts: TransformOptions = {}): TransformAnimation {
  return lazy(mobject, () => mobject.copy().setColor(color), opts, {}, TransformAnimation);
}
/** Scales the mobject about its center (Manim `ScaleInPlace`). */
export function ScaleInPlace(mobject: Mobject, scaleFactor: number, opts: TransformOptions = {}): TransformAnimation {
  return lazy(mobject, () => mobject.copy().scale(scaleFactor), opts, {}, TransformAnimation);
}
/** Shrinks the mobject to its center (Manim `ShrinkToCenter`). */
export function ShrinkToCenter(mobject: Mobject, opts: TransformOptions = {}): TransformAnimation {
  return ScaleInPlace(mobject, 0, opts);
}
/** Morphs the mobject into `function(copy)` (Manim `ApplyFunction`): the function changes the
 * copy, or returns a new Mobject. */
export function ApplyFunction(
  func: (mobject: Mobject) => Mobject,
  mobject: Mobject,
  opts: TransformOptions = {},
): TransformAnimation {
  return lazy(
    mobject,
    () => {
      const target: unknown = func(mobject.copy());
      if (!(target instanceof Mobject)) {
        return wrong("ApplyFunction", "the function must return a Mobject", "return the mobject that it changes");
      }
      return target;
    },
    opts,
    {},
    TransformAnimation,
  );
}
/** The 2x2 matrix of a 2x2 or 3x3 matrix (Manim `initialize_matrix`). */
function matrix2(matrix: readonly (readonly number[])[]): [[number, number], [number, number]] {
  const n = matrix.length;
  const ok = (n === 2 || n === 3) && matrix.every((row) => row.length === n);
  if (!ok) wrong("ApplyMatrix", "the matrix must be 2x2 or 3x3", "write [[a, b], [c, d]]");
  const at = (i: number, j: number): number => matrix[i]?.[j] ?? 0;
  return [
    [at(0, 0), at(0, 1)],
    [at(1, 0), at(1, 1)],
  ];
}
/** Manim `ApplyMatrix`. */
export class ApplyMatrixAnimation extends TransformAnimation {
  /** The matrix as 3x3: a 2x2 matrix in the top left of the identity (Manim
   * `initialize_matrix`). An error for other sizes. */
  initializeMatrix(matrix: readonly (readonly number[])[]): number[][] {
    const [[a, b], [c, d]] = matrix2(matrix);
    const at = (i: number, j: number): number => matrix[i]?.[j] ?? (i === j ? 1 : 0);
    const three = matrix.length === 3;
    return [
      [a, b, three ? at(0, 2) : 0],
      [c, d, three ? at(1, 2) : 0],
      three ? [at(2, 0), at(2, 1), at(2, 2)] : [0, 0, 1],
    ];
  }
}

/** Moves every point `p` to `matrix · (p - aboutPoint) + aboutPoint` (Manim `ApplyMatrix`; 3
 * seconds). A 3x3 matrix uses its 2x2 top left part. */
export function ApplyMatrix(
  matrix: readonly (readonly number[])[],
  mobject: Mobject,
  opts: TransformOptions & { aboutPoint?: Point | null | undefined } = {},
): ApplyMatrixAnimation {
  const { aboutPoint: aboutPointValue = ORIGIN, ...rest } = opts;
  const aboutPoint = aboutPointValue ?? ORIGIN;
  const [[a, b], [c, d]] = matrix2(matrix);
  const f = (p: Point): Point => {
    const [x, y] = sub(p, aboutPoint);
    return [a * x + b * y + aboutPoint[0], c * x + d * y + aboutPoint[1]];
  };
  return lazy(mobject, () => mobject.copy().applyFunction(f), { runTime: 3, ...rest }, {}, ApplyMatrixAnimation);
}
/** Moves every point `z` (a complex number `[re, im]`) to `function(z)` (Manim
 * `ApplyComplexFunction`). The points move in straight lines, as in Manim CE 0.22.1: its
 * `_init_path_func` would set the path arc from `function(1)`, but nothing calls it. */
export function ApplyComplexFunction(
  func: (z: Point) => Point,
  mobject: Mobject,
  opts: TransformOptions = {},
): TransformAnimation {
  return lazy(mobject, () => mobject.copy().applyFunction(func), opts, {}, TransformAnimation);
}
/** Each mobject moves to the place of the next one, the last to the first (Manim
 * `CyclicReplace`), along arcs of `pathArc` (90°). */
export function CyclicReplace(...args: (Mobject | TransformOptions)[]): TransformAnimation {
  const [items, opts = {}] = split<Mobject, TransformOptions>(args);
  const first = items[0];
  const group = items.length === 1 && first != null ? first : VGroup(items);
  return lazy(
    group,
    () => {
      const target = group.copy();
      const parts = target.submobjects;
      const cycled = [parts.at(-1), ...parts.slice(0, -1)];
      cycled.forEach((m1, i) => {
        const m2 = group.submobjects[i];
        if (m1 != null && m2 != null) m1.moveTo(m2);
      });
      return target;
    },
    { pathArc: 90 * DEGREES, ...opts },
    {},
    TransformAnimation,
  );
}
/** Two mobjects change places (Manim `Swap`: `CyclicReplace` of two). */
export function Swap(...args: (Mobject | TransformOptions)[]): TransformAnimation {
  return CyclicReplace(...args);
}

/** Plays two animations, and morphs the mobject of the first into the mobject of the second
 * (Manim `TransformAnimations`). Both run for the longer run time. */
export function TransformAnimations(
  startAnim: Animation,
  endAnim: Animation,
  opts: TransformOptions = {},
): TransformAnimation {
  const runTime = opts.runTime ?? Math.max(startAnim.getRunTime(), endAnim.getRunTime());
  startAnim.setRunTime(runTime);
  endAnim.setRunTime(runTime);
  const from = startAnim.mobject;
  const to = endAnim.mobject;
  if (from == null || to == null) {
    return wrong("TransformAnimations", "both animations need a mobject");
  }
  const a = new TransformBetween(from, { rateFunc: squishRateFunc(smooth), ...opts, runTime });
  a.targetMobject = to;
  a.parts = [startAnim, endAnim];
  return a;
}

/** `TransformAnimations`: plays its two animations, then morphs between their mobjects. */
class TransformBetween extends TransformAnimation {
  parts: Animation[] = [];
  override begin(): void {
    for (const p of this.parts) p.begin();
    this.startingMobject = this.mobject?.copy();
  }
  override interpolate(alpha: number): void {
    for (const p of this.parts) p.interpolate(alpha);
    const [from, to] = [this.mobject, this.targetMobject];
    if (from == null || to == null) return;
    const h = engine.transform(raw(from), raw(to.copy()));
    h.setRateFunc(rawRate(this.rateFunc));
    h.begin();
    h.interpolate(alpha);
  }
  override finish(): void {
    for (const p of this.parts) p.finish();
    if (this.mobject != null && this.targetMobject != null) this.mobject.become(this.targetMobject);
  }
}

// --- fades ----------------------------------------------------------------------------

/** The options of FadeIn (Manim's keyword arguments). */
export type FadeInOptions = AnimationOptions & {
  shift?: Point | null | undefined;
  scale?: number | null | undefined;
  targetPosition?: Point | Mobject | null | undefined;
};
/** The options of FadeOut (Manim's keyword arguments). */
export type FadeOutOptions = FadeInOptions;

/** The mobject that a fade plays: the one mobject, or a group of them (Manim `Group`). */
function faded(first: Mobject, others: readonly Mobject[]): Mobject {
  return others.length === 0 ? first : VGroup(first, ...others);
}

/** Manim's `_Fade._create_faded_mobject`. */
function fadedCopy(mob: Mobject, fadeIn: boolean, shift: Point, scale: number, pointTarget: boolean): Mobject {
  const k = fadeIn && !pointTarget ? -1 : 1;
  return mob
    .copy()
    .fade(1)
    .shift([shift[0] * k, shift[1] * k])
    .scale(scale);
}

/** The target of a FadeIn: a copy of `mob`. If `mob` itself was built hidden (every member at
 * opacity 0, both opacities 0, as `setOpacity(0)` leaves it), the copy is revealed to opacity 1
 * on every both-zero member, as the engine's FadeIn does. A `mob` with any member above opacity
 * 0 ends exactly as built, as in Manim: a hollow shape (fill 0, stroke 1) stays hollow, a shape
 * at opacity 0.5 ends at 0.5, and a member hidden inside a visible composite — a label hidden in
 * place, an outline counterpart drawn at opacity 0, a subgroup not drawn — stays hidden. */
function revealedCopy(mob: Mobject): Mobject {
  const copy = mob.copy();
  const family = copy.getFamily();
  const hidden = family.every((member) => member.getFillOpacity() === 0 && member.getStrokeOpacity() === 0);
  if (hidden) {
    for (const member of family) {
      if (member.getFillOpacity() === 0 && member.getStrokeOpacity() === 0) member.setOpacity(1, { family: false });
    }
  }
  return copy;
}

/** Fades in one or more mobjects: `FadeIn(a, b, { shift })`. Several fade in as one group. A
 * mobject built hidden as a whole (`setOpacity(0)`) is revealed and ends at full opacity; a
 * visible composite ends exactly as built (its hidden members stay hidden), and a mobject at
 * any opacity above 0 ends at its own opacity, as in Manim. To reveal one hidden part, fade
 * that part in itself. */
export function FadeIn(...args: (Mobject | FadeInOptions)[]): TransformAnimation {
  const [items, o = {}] = split<Mobject, FadeInOptions>(args);
  const [first, ...others] = items;
  if (first == null) return wrong("FadeIn", "no mobject to fade in", "write FadeIn(mob)");
  const mob = faded(first, others);
  const { targetPosition, shift: given, scale: scaleValue = 1, ...rest } = o ?? {};
  const scale = scaleValue ?? 1;
  const shift = targetPosition == null ? (given ?? ORIGIN) : sub(centerOf(targetPosition), mob.getCenter());
  const pointTarget = targetPosition != null;
  const fadeShift = pointTarget ? mul(shift, -1) : shift;
  const a = transformOf(
    engine.fadeIn(raw(mob)),
    mob,
    mob,
    { ...rest, shift: fadeShift, scale } as TransformOptions,
    {
      introducer: true,
    },
    {
      target: () => revealedCopy(mob),
      start: () => fadedCopy(mob, true, shift, scale, pointTarget),
    },
  );
  return a;
}
/** Fades out one or more mobjects, then removes them: `FadeOut(a, b, { shift })`. Several fade
 * out as one group. */
export function FadeOut(...args: (Mobject | FadeOutOptions)[]): TransformAnimation {
  const [items, o = {}] = split<Mobject, FadeOutOptions>(args);
  const [first, ...others] = items;
  if (first == null) return wrong("FadeOut", "no mobject to fade out", "write FadeOut(mob)");
  const mob = faded(first, others);
  const { targetPosition, shift: givenValue = ORIGIN, scale: scaleValue = 1, ...rest } = o ?? {};
  const given = givenValue ?? ORIGIN;
  const scale = scaleValue ?? 1;
  const shift = targetPosition == null ? given : sub(centerOf(targetPosition), mob.getCenter());
  const hooks = { target: () => fadedCopy(mob, false, shift, scale, targetPosition != null) };
  if (targetPosition != null) {
    const handle = engine.fadeOutTo(raw(mob), centerOf(targetPosition));
    return transformOf(handle, mob, undefined, { ...rest, scale } as TransformOptions, { remover: true }, hooks);
  }
  return transformOf(
    engine.fadeOut(raw(mob)),
    mob,
    undefined,
    { ...rest, shift, scale } as TransformOptions,
    {
      remover: true,
    },
    hooks,
  );
}

function mul(v: Point, k: number): Point {
  return [v[0] * k, v[1] * k];
}

/** The options of FadeTransform (Manim's keyword arguments). */
export type FadeTransformOptions = AnimationOptions & {
  /** True: each stretches onto the other's box. False: each scales to fit `dimToMatch`. */
  stretch?: boolean | null | undefined;
  /** 0 (x) or 1 (y, the default): the size that matches when `stretch` is false. */
  dimToMatch?: number | null | undefined;
};

/** Manim `FadeTransform`: the members of `ghostTo`. */
export class FadeTransformAnimation extends TransformAnimation {
  stretch = true;
  dimToMatch = 1;
  /** `source` takes the box of `target`, then becomes invisible (Manim `ghost_to`). */
  ghostTo(source: Mobject, target: Mobject): void {
    if (target.hasPoints() || target.submobjects.length > 0) {
      source.replace(target, { stretch: this.stretch, dimToMatch: this.dimToMatch });
    }
    source.setOpacity(0);
  }
}

/** `mobject` stretches onto `targetMobject` while it fades out, and `targetMobject` fades in
 * from `mobject`'s box (Manim `FadeTransform`). At the end the target takes its place. */
export function FadeTransform(
  mobject: Mobject,
  targetMobject: Mobject,
  opts: FadeTransformOptions = {},
): FadeTransformAnimation {
  const { stretch: stretchValue = true, dimToMatch: dimToMatchValue = 1, ...rest } = opts;
  const stretch = stretchValue ?? true;
  const dimToMatch = dimToMatchValue ?? 1;
  const a = engineAnimation(
    FadeTransformAnimation,
    engine.fadeTransform(raw(mobject), raw(targetMobject), stretch, dimToMatch),
    mobject,
    rest,
    {},
  );
  a.targetMobject = targetMobject;
  a.stretch = stretch;
  a.dimToMatch = dimToMatch;
  a.replaceMobjectWithTargetInScene = true;
  return a;
}
/** Manim `FadeTransformPieces`: `ghostTo` goes member by member. */
class FadeTransformPiecesAnimation extends FadeTransformAnimation {
  override ghostTo(source: Mobject, target: Mobject): void {
    const targets = target.getFamily();
    source.getFamily().forEach((m, i) => {
      const t = targets[i];
      if (t != null) super.ghostTo(m, t);
    });
  }
}

/** `FadeTransform` part by part: each submobject of `mobject` goes to the submobject of
 * `targetMobject` at the same place in the list (Manim `FadeTransformPieces`). It is one
 * transform, as in Manim: the rate and the lag ratio apply to all the parts together. */
export function FadeTransformPieces(
  mobject: Mobject,
  targetMobject: Mobject,
  opts: FadeTransformOptions = {},
): FadeTransformAnimation {
  const { stretch: stretchValue = true, dimToMatch: dimToMatchValue = 1, ...rest } = opts;
  const stretch = stretchValue ?? true;
  const dimToMatch = dimToMatchValue ?? 1;
  const a = engineAnimation(
    FadeTransformPiecesAnimation,
    engine.fadeTransformPieces(raw(mobject), raw(targetMobject), stretch, dimToMatch),
    mobject,
    rest,
    {},
  );
  a.targetMobject = targetMobject;
  a.stretch = stretch;
  a.dimToMatch = dimToMatch;
  a.replaceMobjectWithTargetInScene = true;
  return a;
}

// --- creation -------------------------------------------------------------------------

/** Draws the strokes of the mobject from their start (Manim `Create`; `lagRatio` 1: one part
 * after another). */
export function Create(mobject: Mobject, opts: AnimationOptions = {}): Animation {
  return engineAnimation(Animation, engine.create(raw(mobject)), mobject, opts, { lagRatio: 1, introducer: true });
}
/** Undraws the strokes, then removes the mobject (Manim `Uncreate`: `Create` with
 * `reverseRateFunction` and `remover`). */
export function Uncreate(mobject: Mobject, opts: AnimationOptions = {}): Animation {
  const { reverseRateFunction: reverseRateFunctionValue = true, ...rest } = opts;
  const reverseRateFunction = reverseRateFunctionValue ?? true;
  if (!reverseRateFunction) {
    return engineAnimation(
      Animation,
      engine.create(raw(mobject)),
      mobject,
      { ...rest, remover: rest.remover ?? true },
      {
        lagRatio: 1,
      },
    );
  }
  const a = engineAnimation(Animation, engine.uncreate(raw(mobject)), mobject, rest, { lagRatio: 1, remover: true });
  a.reverseRateFunction = true;
  return a;
}

/** The options of DrawBorderThenFill (Manim's keyword arguments). */
export type DrawBorderThenFillOptions = AnimationOptions & {
  /** The width of every outline: 2 by default, as in Manim. */
  strokeWidth?: number | null | undefined;
  /** The colour of every outline. Without it, the stroke colour of the part (or its colour). */
  strokeColor?: Color | null | undefined;
};

/** Manim `DrawBorderThenFill`, `Write` and `Unwrite`. */
export class DrawBorderThenFillAnimation extends Animation {
  strokeWidth = 2;
  strokeColor: Color | undefined | null;
  /** The last part goes first (Manim `Write(reverse=True)`). */
  reverse = false;
  /** The outlines: a copy with no fill (Manim `get_outline`). */
  getOutline(): Mobject | undefined | null {
    const outline = this.mobject?.copy();
    if (outline == null) return undefined;
    outline.setFill({ opacity: 0 });
    for (const m of withPoints(outline)) m.setStroke(this.getStrokeColor(m), { width: this.strokeWidth });
    return outline;
  }
  /** The colour of the outline of `vmobject` (Manim `get_stroke_color`). */
  getStrokeColor(vmobject: Mobject): Color {
    if (this.strokeColor != null) return this.strokeColor;
    return vmobject.getStrokeWidth() > 0 ? vmobject.getStrokeColor() : vmobject.getFillColor();
  }
  override getAllMobjects(): Mobject[] {
    const outline = this.getOutline();
    return [...super.getAllMobjects(), ...(outline == null ? [] : [outline])];
  }
  /** Sets one part at `alpha` (Manim `interpolate_submobject`): the first half draws the
   * outline, the second half blends from the outline to the part. */
  override interpolateSubmobject(
    submobject: Mobject,
    startingSubmobject: Mobject,
    outline: Mobject | number,
    alpha = 0,
  ): this {
    if (!(outline instanceof Mobject)) return this;
    if (alpha < 0.5) {
      becomePartial(submobject, outline, 0, 2 * alpha);
      submobject.setFill({ opacity: outline.getFillOpacity() });
      submobject.setStroke(outline.getStrokeColor(), { width: outline.getStrokeWidth() });
    } else blend(submobject, outline, startingSubmobject, 2 * alpha - 1);
    return this;
  }
  /** Reverses the order of the parts (Manim `reverse_submobjects`). */
  reverseSubmobjects(): void {
    if (this.mobject != null) invert(this.mobject);
  }
}

/** Draws the outlines, then fills them (Manim `DrawBorderThenFill`; 2 seconds, rate
 * `doubleSmooth`). */
export function DrawBorderThenFill(
  vmobject: Mobject,
  opts: DrawBorderThenFillOptions = {},
): DrawBorderThenFillAnimation {
  const { strokeWidth, strokeColor, ...rest } = opts;
  const a = engineAnimation(
    DrawBorderThenFillAnimation,
    engine.drawBorderThenFill(
      raw(vmobject),
      strokeWidth == null ? undefined : strokeWidth,
      strokeColor == null ? undefined : strokeColor,
    ),
    vmobject,
    rest,
    { rate: doubleSmooth, introducer: true },
  );
  a.strokeWidth = strokeWidth ?? 2;
  a.strokeColor = strokeColor;
  return a;
}
/** Draws the mobject part by part, outline then fill (Manim `Write`): 1 second, or 2 seconds
 * from 15 parts with points; rate `linear`. With `reverse`, the last part goes first and the
 * mobject is removed at the end, as in Manim. */
export function Write(
  vmobject: Mobject,
  opts: AnimationOptions & { reverse?: boolean | null | undefined } = {},
): DrawBorderThenFillAnimation {
  const { reverse: reverseValue = false, ...rest } = opts;
  const reverse = reverseValue ?? false;
  const parts = withPoints(vmobject).length;
  const a = engineAnimation(DrawBorderThenFillAnimation, engine.write(raw(vmobject), reverse), vmobject, rest, {
    rate: linear,
    lagRatio: Math.min(4 / Math.max(1, parts), 0.2),
    introducer: !reverse,
    remover: reverse,
  });
  a.strokeWidth = 1;
  a.reverse = reverse;
  return a;
}
/** `Write` backwards (Manim `Unwrite`). With `reverse` (the default) the last part is erased
 * first and the mobject is removed at the end. With `reverse: false`, the mobject stays on the
 * scene with no points, as in Manim. */
export function Unwrite(
  vmobject: Mobject,
  opts: AnimationOptions & { reverse?: boolean | null | undefined } = {},
): DrawBorderThenFillAnimation {
  const { reverse: reverseValue = true, ...rest } = opts;
  const reverse = reverseValue ?? true;
  const parts = withPoints(vmobject).length;
  const a = engineAnimation(DrawBorderThenFillAnimation, engine.unwrite(raw(vmobject), reverse), vmobject, rest, {
    rate: linear,
    lagRatio: Math.min(4 / Math.max(1, parts), 0.2),
    remover: reverse,
  });
  a.strokeWidth = 1;
  a.reverse = reverse;
  a.reverseRateFunction = true;
  return a;
}

/** Manim `ShowPartial`: each member shows the part of its path that `getBounds(alpha)` gives.
 * `ShowPartial` itself has no bounds: use `Create` or `ShowPassingFlash`, or extend it. */
export class ShowPartialAnimation extends Animation {
  /** The proportions `[lower, upper]` of the path to show at `alpha` (Manim `_get_bounds`). */
  getBounds(_alpha: number): [number, number] {
    return wrong("ShowPartial", "ShowPartial has no bounds", "use m.Create or m.ShowPassingFlash");
  }
  override interpolateSubmobject(submobject: Mobject, startingSubmobject: Mobject, alpha: number): this {
    const [a, b] = this.getBounds(alpha);
    becomePartial(submobject, startingSubmobject, a, b);
    return this;
  }
}

/** Shows a part of each path (Manim `ShowPartial`); extend it with `getBounds`. */
export function ShowPartial(mobject: Mobject, opts: AnimationOptions = {}): ShowPartialAnimation {
  return new ShowPartialAnimation(mobject, opts);
}

/** Manim `ShowIncreasingSubsets` and the text animations built on it. */
export class ShowIncreasingSubsetsAnimation extends Animation {
  allSubmobs: Mobject[] = [];
  intFunc: (x: number) => number = Math.floor;
  override interpolateMobject(alpha: number): void {
    const n = this.allSubmobs.length;
    const value = this.reverseRateFunction ? 1 - this.rateFunc(alpha) : this.rateFunc(alpha);
    this.updateSubmobjectList(Math.trunc(this.intFunc(value * n)));
  }
  /** Shows the first `index` submobjects and hides the others (Manim `update_submobject_list`). */
  updateSubmobjectList(index: number): void {
    this.allSubmobs.forEach((m, i) => m.setOpacity(i < index ? 1 : 0));
  }
}

/** The options of ShowIncreasingSubsets (Manim's keyword arguments). */
export type ShowIncreasingSubsetsOptions = AnimationOptions & {
  /** Rounds the number of shown submobjects (Manim `int_func`, `np.floor`). */
  intFunc?: ((x: number) => number) | null | undefined;
};

function subsets<T extends ShowIncreasingSubsetsAnimation>(
  Cls: new (mobject?: Mobject | null | undefined, opts?: AnimationOptions | null | undefined) => T,
  group: Mobject,
  opts: ShowIncreasingSubsetsOptions,
  intFunc: (x: number) => number,
): T {
  const { intFunc: given, ...rest } = opts;
  const all = group.submobjects;
  for (const m of all) m.setOpacity(0);
  const a = new Cls(group, { suspendMobjectUpdating: false, ...rest });
  a.allSubmobs = all;
  a.intFunc = given ?? intFunc;
  return a;
}

/** Shows the submobjects one more at a time (Manim `ShowIncreasingSubsets`). */
export function ShowIncreasingSubsets(
  group: Mobject,
  opts: ShowIncreasingSubsetsOptions = {},
): ShowIncreasingSubsetsAnimation {
  return subsets(ShowIncreasingSubsetsAnimation, group, opts, Math.floor);
}

class OneByOne extends ShowIncreasingSubsetsAnimation {
  override updateSubmobjectList(index: number): void {
    this.allSubmobs.forEach((m, i) => m.setOpacity(i === index - 1 ? 1 : 0));
  }
}

/** Shows one submobject at a time (Manim `ShowSubmobjectsOneByOne`). */
export function ShowSubmobjectsOneByOne(
  group: Mobject | readonly Mobject[],
  opts: ShowIncreasingSubsetsOptions = {},
): ShowIncreasingSubsetsAnimation {
  const g = group instanceof Mobject ? group : VGroup([...group]);
  return subsets(OneByOne, g, opts, Math.ceil);
}

/** The options of AddTextLetterByLetter (Manim's keyword arguments). */
export type LetterByLetterOptions = ShowIncreasingSubsetsOptions & {
  /** Seconds for each letter (0.1). Without `runTime`, the run time is the letters times this. */
  timePerChar?: number | null | undefined;
};

/** Manim's run time of a letter-by-letter animation: `max(1 / frame_rate, time_per_char)` for
 * each letter, at Manim's 60 frames a second. */
function letterTime(text: Mobject, timePerChar: number): number {
  if (withPoints(text).length === 0) {
    return wrong("AddTextLetterByLetter", "the text has no letters", "give a Text with characters");
  }
  return Math.max(1 / 60, timePerChar) * text.submobjects.length;
}

/** Shows the letters of a text one at a time (Manim `AddTextLetterByLetter`; rate `linear`,
 * `timePerChar` 0.1). */
export function AddTextLetterByLetter(text: Mobject, opts: LetterByLetterOptions = {}): ShowIncreasingSubsetsAnimation {
  const { timePerChar: timePerCharValue = 0.1, runTime, ...rest } = opts;
  const timePerChar = timePerCharValue ?? 0.1;
  const time = runTime ?? letterTime(text, timePerChar);
  return subsets(
    ShowIncreasingSubsetsAnimation,
    text,
    { rateFunc: linear, introducer: true, ...rest, runTime: time },
    Math.ceil,
  );
}
/** Hides the letters of a text one at a time, from the last, then removes it (Manim
 * `RemoveTextLetterByLetter`). */
export function RemoveTextLetterByLetter(
  text: Mobject,
  opts: LetterByLetterOptions = {},
): ShowIncreasingSubsetsAnimation {
  return AddTextLetterByLetter(text, {
    reverseRateFunction: true,
    introducer: false,
    remover: true,
    ...opts,
  });
}
/** Shows a text one part at a time, with a short pause after each (Manim `AddTextWordByWord`).
 * The parts are the submobjects of the text. */
export function AddTextWordByWord(
  textMobject: Mobject,
  opts: AnimationOptions & { timePerChar?: number | null | undefined } = {},
): Animation {
  const { timePerChar: timePerCharValue = 0.06, runTime, ...rest } = opts;
  const timePerChar = timePerCharValue ?? 0.06;
  const steps = textMobject.submobjects.flatMap((word) => {
    const letters = Math.max(1, word.submobjects.length);
    const group = word.submobjects.length > 0 ? word : VGroup(word);
    return [ShowIncreasingSubsets(group, { runTime: timePerChar * letters }), Wait(0.005 * letters ** 1.5)];
  });
  return Succession(...steps, { ...rest, ...(runTime == null ? {} : { runTime }) });
}

/** The options of TypeWithCursor (Manim's keyword arguments). */
export type TypeWithCursorOptions = LetterByLetterOptions & {
  /** The space between the last letter and the cursor (0.1). */
  buff?: number | null | undefined;
  /** The cursor keeps its y (true), or takes the y of the text. */
  keepCursorY?: boolean | null | undefined;
  /** The cursor stays at the end (true), or is removed. */
  leaveCursorOn?: boolean | null | undefined;
};

/** Manim `TypeWithCursor` and `UntypeWithCursor`. */
export class TypeWithCursorAnimation extends ShowIncreasingSubsetsAnimation {
  cursor: Mobject | undefined | null;
  buff = 0.1;
  keepCursorY = true;
  leaveCursorOn = true;
  #cursorY = 0;
  #textY = 0;
  override begin(): void {
    const cursor = this.cursor;
    if (cursor != null && this.mobject != null) {
      this.#cursorY = cursor.getY();
      this.#textY = this.mobject.getY();
      if (this.keepCursorY) cursor.setY(this.#cursorY);
      cursor.setOpacity(0);
      this.mobject.add(cursor);
    }
    super.begin();
  }
  override finish(): void {
    const cursor = this.cursor;
    if (cursor != null) {
      if (this.leaveCursorOn) cursor.setOpacity(1);
      else {
        cursor.setOpacity(0);
        this.mobject?.remove(cursor);
      }
    }
    super.finish();
  }
  override cleanUpFromScene(scene: Scene): void {
    if (!this.leaveCursorOn && this.cursor != null) scene.remove(this.cursor);
    super.cleanUpFromScene(scene);
  }
  override updateSubmobjectList(index: number): void {
    super.updateSubmobjectList(index);
    const cursor = this.cursor;
    if (cursor == null) return;
    const last = this.allSubmobs[index - 1];
    const first = this.allSubmobs[0];
    if (index !== 0 && last != null) cursor.nextTo(last, RIGHT, { buff: this.buff }).setY(this.#textY);
    else if (first != null) cursor.moveTo(first).setY(this.#textY);
    if (this.keepCursorY) cursor.setY(this.#cursorY);
    cursor.setOpacity(1);
  }
}

function typing(
  text: Mobject,
  cursor: Mobject | undefined | null,
  opts: TypeWithCursorOptions,
): TypeWithCursorAnimation {
  const {
    buff: buffValue = 0.1,
    keepCursorY: keepCursorYValue = true,
    leaveCursorOn: leaveCursorOnValue = true,
    timePerChar: timePerCharValue = 0.1,
    runTime,
    ...rest
  } = opts;
  const buff = buffValue ?? 0.1;
  const keepCursorY = keepCursorYValue ?? true;
  const leaveCursorOn = leaveCursorOnValue ?? true;
  const timePerChar = timePerCharValue ?? 0.1;
  const time = runTime ?? letterTime(text, timePerChar);
  const a = subsets(TypeWithCursorAnimation, text, { rateFunc: linear, ...rest, runTime: time }, Math.ceil);
  a.cursor = cursor;
  a.buff = buff;
  a.keepCursorY = keepCursorY;
  a.leaveCursorOn = leaveCursorOn;
  return a;
}

/** Types a text letter by letter, with `cursor` after the last letter (Manim `TypeWithCursor`). */
export function TypeWithCursor(
  text: Mobject,
  cursor: Mobject,
  opts: TypeWithCursorOptions = {},
): TypeWithCursorAnimation {
  return typing(text, cursor, { introducer: true, ...opts });
}
/** Deletes a text letter by letter from the end, with `cursor` after the last letter, then
 * removes it (Manim `UntypeWithCursor`). */
export function UntypeWithCursor(
  text: Mobject,
  cursor?: Mobject | null | undefined,
  opts: TypeWithCursorOptions = {},
): TypeWithCursorAnimation {
  return typing(text, cursor, { reverseRateFunction: true, introducer: false, remover: true, ...opts });
}

/** Manim `SpiralIn`: the shapes fly in along a spiral and fade in. */
class SpiralInAnimation extends Animation {
  shapes: Mobject[] = [];
  scaleFactor = 8;
  fadeInFraction = 0.3;
  shapeCenter: Point = ORIGIN;
  moves: { initial: Point; final: Point }[] = [];
  override interpolateMobject(alpha: number): void {
    const t = this.rateFunc(alpha);
    const parts = this.mobject?.submobjects ?? [];
    parts.forEach((shape, i) => {
      const original = this.shapes[i];
      const move = this.moves[i];
      if (original == null || move == null) return;
      shape.restore();
      const fill = original.getFillOpacity();
      const stroke = original.getStrokeOpacity();
      shape.shift(mul(sub(move.final, move.initial), t));
      shape.rotate(TAU * t, { aboutPoint: this.shapeCenter });
      shape.rotate(-TAU * t, { aboutPoint: centerOfMass(shape) });
      shape.setFill({ opacity: Math.min(fill, (t * fill) / this.fadeInFraction) });
      shape.setStroke({ opacity: Math.min(stroke, (t * stroke) / this.fadeInFraction) });
    });
  }
}

/** The submobjects of `shapes` fly in from `scaleFactor` times their distance to the center,
 * along a spiral, and fade in (Manim `SpiralIn`). */
export function SpiralIn(
  shapes: Mobject,
  opts: AnimationOptions & { scaleFactor?: number | null | undefined; fadeInFraction?: number | null | undefined } = {},
): Animation {
  const { scaleFactor: scaleFactorValue = 8, fadeInFraction: fadeInFractionValue = 0.3, ...rest } = opts;
  const scaleFactor = scaleFactorValue ?? 8;
  const fadeInFraction = fadeInFractionValue ?? 0.3;
  const originals = shapes.copy().submobjects;
  const center = shapes.getCenter();
  const moves = shapes.submobjects.map((shape) => {
    const final = shape.getCenter();
    const initial = [
      final[0] + (final[0] - center[0]) * scaleFactor,
      final[1] + (final[1] - center[1]) * scaleFactor,
    ] as Point;
    shape.moveTo(initial);
    shape.saveState();
    return { initial, final };
  });
  const a = new SpiralInAnimation(shapes, { introducer: true, ...rest });
  a.shapes = originals;
  a.scaleFactor = scaleFactor;
  a.fadeInFraction = fadeInFraction;
  a.shapeCenter = center;
  a.moves = moves;
  return a;
}

// --- growing --------------------------------------------------------------------------

/** The options of the Grow animations (Manim's keyword arguments). */
export type GrowOptions = TransformOptions & {
  /** The colour at the start of the growth. */
  pointColor?: Color | null | undefined;
};

function grow(
  handle: RawAnimation,
  mobject: Mobject,
  point: Point,
  opts: GrowOptions,
  start?: (() => Mobject) | null | undefined,
): TransformAnimation {
  const { pointColor, ...rest } = opts;
  const startCopy = (): Mobject => {
    const s = mobject.copy().scale(0).moveTo(point);
    return pointColor == null ? s : s.setColor(pointColor);
  };
  return transformOf(
    handle,
    mobject,
    mobject,
    rest,
    { introducer: true },
    {
      target: () => mobject,
      start: start ?? startCopy,
    },
  );
}

/** Grows the mobject from `point` (Manim `GrowFromPoint`). */
export function GrowFromPoint(mobject: Mobject, point: Point, opts: GrowOptions = {}): TransformAnimation {
  return grow(
    engine.growFromPoint(raw(mobject), point, opts.pointColor == null ? undefined : opts.pointColor),
    mobject,
    point,
    opts,
  );
}
/** Grows the mobject from its center (Manim `GrowFromCenter`). */
export function GrowFromCenter(mobject: Mobject, opts: GrowOptions = {}): TransformAnimation {
  return grow(
    engine.growFromCenter(raw(mobject), opts.pointColor == null ? undefined : opts.pointColor),
    mobject,
    mobject.getCenter(),
    opts,
  );
}
/** Grows the mobject from the critical point in direction `edge` (Manim `GrowFromEdge`). */
export function GrowFromEdge(mobject: Mobject, edge: Point, opts: GrowOptions = {}): TransformAnimation {
  const point = mobject.getCriticalPoint(edge);
  return grow(
    engine.growFromEdge(raw(mobject), edge, opts.pointColor == null ? undefined : opts.pointColor),
    mobject,
    point,
    opts,
  );
}
/** Grows an arrow from its start (Manim `GrowArrow`). */
export function GrowArrow(arrow: Mobject, opts: GrowOptions = {}): TransformAnimation {
  const point = arrow.getStart();
  return grow(
    engine.growArrow(raw(arrow), opts.pointColor == null ? undefined : opts.pointColor),
    arrow,
    point,
    opts,
    () => {
      const s = arrow.copy().scale(0, { aboutPoint: point });
      return opts.pointColor == null ? s : s.setColor(opts.pointColor);
    },
  );
}
/** Manim's `spiral_path(angle)`: each point turns by `(alpha - 1) * angle` about its start. */
function spiralPath(angle: number): PathFunc {
  return (starts, ends, alpha) =>
    starts.map((p, i) => {
      const e = ends[i] ?? p;
      const [s, c] = [Math.sin((alpha - 1) * angle), Math.cos((alpha - 1) * angle)];
      const d = sub(e, p);
      return [p[0] + alpha * (d[0] * c - d[1] * s), p[1] + alpha * (d[0] * s + d[1] * c)];
    });
}
/** Grows the mobject from its center while it turns by `angle` (Manim `SpinInFromNothing`;
 * π/2). */
export function SpinInFromNothing(
  mobject: Mobject,
  opts: GrowOptions & { angle?: number | null | undefined } = {},
): TransformAnimation {
  const { angle: angleValue = PI / 2, ...rest } = opts;
  const angle = angleValue ?? PI / 2;
  return GrowFromCenter(mobject, { ...rest, pathFunc: spiralPath(angle) });
}

// --- indication -----------------------------------------------------------------------

/** Scales the mobject by `scaleFactor` and gives it `color`, then goes back (Manim `Indicate`;
 * rate `thereAndBack`). The default colour is Manim's `PURE_YELLOW`. */
export function Indicate(
  mobject: Mobject,
  opts: TransformOptions & { scaleFactor?: number | null | undefined; color?: Color | null | undefined } = {},
): TransformAnimation {
  const { scaleFactor: scaleFactorValue = 1.2, color: colorValue = PURE_YELLOW, ...rest } = opts;
  const scaleFactor = scaleFactorValue ?? 1.2;
  const color = colorValue ?? PURE_YELLOW;
  return transformOf(
    engine.indicate(raw(mobject), scaleFactor, color),
    mobject,
    undefined,
    rest,
    {
      rate: thereAndBack,
    },
    {
      target: () => mobject.copy().scale(scaleFactor).setColor(color),
    },
  );
}

/** A dot that covers the frame shrinks onto `focusPoint` (a point or a mobject), then goes
 * (Manim `FocusOn`; 2 seconds). */
export function FocusOn(
  focusPoint: Point | Mobject,
  opts: TransformOptions & { opacity?: number | null | undefined; color?: Color | null | undefined } = {},
): TransformAnimation {
  const { opacity: opacityValue = 0.2, color: colorValue = GREY, ...rest } = opts;
  const opacity = opacityValue ?? 0.2;
  const color = colorValue ?? GREY;
  const radius = FRAME_WIDTH / 2 + FRAME_HEIGHT / 2;
  const start = Dot(centerOf(focusPoint), { radius, strokeWidth: 0, fillColor: color, fillOpacity: 0 });
  const little = Dot(centerOf(focusPoint), { radius: 0 }).setFill(color, { opacity });
  little.addUpdater((d) => d.moveTo(centerOf(focusPoint)));
  return transformOf(
    engine.transform(raw(start), raw(little)),
    start,
    little,
    { runTime: 2, ...rest },
    {
      remover: true,
    },
    {
      target: () => little,
    },
  );
}

/** The options of Flash (Manim's keyword arguments). */
export type FlashOptions = AnimationOptions & {
  lineLength?: number | null | undefined;
  numLines?: number | null | undefined;
  flashRadius?: number | null | undefined;
  lineStrokeWidth?: number | null | undefined;
  color?: Color | null | undefined;
  timeWidth?: number | null | undefined;
};

/** Manim `Flash`: its lines and their animations. */
export class FlashAnimation extends Animation {
  point: Point = ORIGIN;
  lineLength = 0.2;
  numLines = 12;
  flashRadius = 0.1;
  lineStrokeWidth = 3;
  color: Color = PURE_YELLOW;
  timeWidth = 1;
  /** The lines, as a VGroup (Manim `create_lines`). */
  createLines(): Mobject {
    const lines = Array.from({ length: this.numLines }, (_, i) =>
      Line(this.point, [this.point[0] + this.lineLength, this.point[1]])
        .shift([this.flashRadius, 0])
        .rotate((i * TAU) / this.numLines, { aboutPoint: this.point }),
    );
    return VGroup(lines).setColor(this.color).setStroke({ width: this.lineStrokeWidth });
  }
  /** A ShowPassingFlash for each line (Manim `create_line_anims`). */
  createLineAnims(): Animation[] {
    return this.createLines().submobjects.map((line) =>
      ShowPassingFlash(line, { timeWidth: this.timeWidth, runTime: this.getRunTime() }),
    );
  }
}

/** Lines that flash outward around a point, or around the center of a mobject (Manim `Flash`).
 * Each line runs from `flashRadius` to `flashRadius + lineLength` from the center. */
export function Flash(point: Point | Mobject, opts: FlashOptions = {}): FlashAnimation {
  const {
    lineLength: lineLengthValue = 0.2,
    numLines: numLinesValue = 12,
    flashRadius: flashRadiusValue = 0.1,
    lineStrokeWidth: lineStrokeWidthValue = 3,
    color: colorValue = PURE_YELLOW,
    timeWidth: timeWidthValue = 1,
    ...rest
  } = opts;
  const lineLength = lineLengthValue ?? 0.2;
  const numLines = numLinesValue ?? 12;
  const flashRadius = flashRadiusValue ?? 0.1;
  const lineStrokeWidth = lineStrokeWidthValue ?? 3;
  const color = colorValue ?? PURE_YELLOW;
  const timeWidth = timeWidthValue ?? 1;
  const center = centerOf(point);
  const options = { lineLength, numLines, flashRadius, lineStrokeWidth, color, timeWidth };
  const a = engineAnimation(FlashAnimation, engine.flash(center, options), undefined, rest, {});
  Object.assign(a, { point: center, ...options });
  return a;
}

/** A part of each path, of length `timeWidth`, passes along it (Manim `ShowPassingFlash`). The
 * mobject is removed at the end. */
export function ShowPassingFlash(
  mobject: Mobject,
  opts: AnimationOptions & { timeWidth?: number | null | undefined } = {},
): ShowPartialAnimation {
  const { timeWidth: timeWidthValue = 0.1, ...rest } = opts;
  const timeWidth = timeWidthValue ?? 0.1;
  const a = new PassingFlash(mobject, { remover: true, introducer: true, ...rest });
  a.timeWidth = timeWidth;
  return a;
}

class PassingFlash extends ShowPartialAnimation {
  timeWidth = 0.1;
  override getBounds(alpha: number): [number, number] {
    const upper = mix(0, 1 + this.timeWidth, alpha);
    return [Math.max(upper - this.timeWidth, 0), Math.min(upper, 1)];
  }
  override finish(): void {
    super.finish();
    for (const [submob, start] of this.getAllFamiliesZipped()) {
      if (submob != null && start != null) becomePartial(submob, start, 0, 1);
    }
  }
}

/** `ShowPassingFlash` of `nSegments` copies, thinner toward the tail (Manim
 * `ShowPassingFlashWithThinningStrokeWidth`). */
export function ShowPassingFlashWithThinningStrokeWidth(
  vmobject: Mobject,
  opts: AnimationOptions & { nSegments?: number | null | undefined; timeWidth?: number | null | undefined } = {},
): Animation {
  const {
    nSegments: nSegmentsValue = 10,
    timeWidth: timeWidthValue = 0.1,
    remover: removerValue = true,
    ...rest
  } = opts;
  const nSegments = nSegmentsValue ?? 10;
  const timeWidth = timeWidthValue ?? 0.1;
  const remover = removerValue ?? true;
  const width = vmobject.getStrokeWidth();
  const steps = Array.from({ length: nSegments }, (_, i) => (nSegments === 1 ? 0 : i / (nSegments - 1)));
  return AnimationGroup(
    ...steps.map((k) =>
      ShowPassingFlash(vmobject.copy().setStroke({ width: width * k }), {
        ...rest,
        remover,
        timeWidth: timeWidth * (1 - k),
      }),
    ),
  );
}

/** Manim `Wiggle`: grows a little and rocks, then settles back. */
export class WiggleAnimation extends Animation {
  scaleValue = 1.1;
  rotationAngle = 0.01 * TAU;
  nWiggles = 6;
  scaleAboutPoint: Point | undefined | null;
  rotateAboutPoint: Point | undefined | null;
  /** The point of the scaling: `scaleAboutPoint`, or the center (Manim `get_scale_about_point`). */
  getScaleAboutPoint(): Point {
    return this.scaleAboutPoint ?? this.mobject?.getCenter() ?? ORIGIN;
  }
  /** The point of the rotation (Manim `get_rotate_about_point`). */
  getRotateAboutPoint(): Point {
    return this.rotateAboutPoint ?? this.mobject?.getCenter() ?? ORIGIN;
  }
  override interpolateSubmobject(submobject: Mobject, startingSubmobject: Mobject, alpha: number): this {
    submobject.setPoints(startingSubmobject.getPoints());
    submobject.scale(mix(1, this.scaleValue, thereAndBack(alpha)), { aboutPoint: this.getScaleAboutPoint() });
    submobject.rotate(wiggle(alpha, this.nWiggles) * this.rotationAngle, {
      aboutPoint: this.getRotateAboutPoint(),
    });
    return this;
  }
}

/** The options of Wiggle (Manim's keyword arguments). */
export type WiggleOptions = AnimationOptions & {
  scaleValue?: number | null | undefined;
  rotationAngle?: number | null | undefined;
  nWiggles?: number | null | undefined;
  scaleAboutPoint?: Point | null | undefined;
  rotateAboutPoint?: Point | null | undefined;
};

/** Grows the mobject by `scaleValue` and rocks it `nWiggles` times by `rotationAngle`, then
 * settles back (Manim `Wiggle`; 2 seconds). */
export function Wiggle(mobject: Mobject, opts: WiggleOptions = {}): WiggleAnimation {
  const {
    scaleValue: scaleValueValue = 1.1,
    rotationAngle: rotationAngleValue = 0.01 * TAU,
    nWiggles: nWigglesValue = 6,
    scaleAboutPoint,
    rotateAboutPoint,
    ...rest
  } = opts;
  const scaleValue = scaleValueValue ?? 1.1;
  const rotationAngle = rotationAngleValue ?? 0.01 * TAU;
  const nWiggles = nWigglesValue ?? 6;
  const a = new WiggleAnimation(mobject, { runTime: 2, ...rest });
  Object.assign(a, { scaleValue, rotationAngle, nWiggles, scaleAboutPoint, rotateAboutPoint });
  return a;
}

/** The shape of Circumscribe: `m.Rectangle` or `m.Circle`. */
export type CircumscribeShape = typeof Rectangle | typeof Circle;
/** The options of Circumscribe (Manim's keyword arguments). */
export type CircumscribeOptions = AnimationOptions & {
  shape?: CircumscribeShape | null | undefined;
  fadeIn?: boolean | null | undefined;
  fadeOut?: boolean | null | undefined;
  timeWidth?: number | null | undefined;
  buff?: number | null | undefined;
  color?: Color | null | undefined;
  strokeWidth?: number | null | undefined;
};
/** A temporary line around the mobject: `Circumscribe(mob, m.Circle, opts)` or
 * `Circumscribe(mob, opts)`. With no fades, a flash of `timeWidth` passes around the shape.
 * `fadeIn` fades the shape in (else it is drawn), and `fadeOut` fades it out (else it is
 * undrawn), each in half the run time. */
export function Circumscribe(
  mobject: Mobject,
  shape: CircumscribeShape | CircumscribeOptions = {},
  opts: CircumscribeOptions = {},
): Animation {
  const o = typeof shape === "function" ? { ...opts, shape } : shape;
  const {
    shape: frame,
    fadeIn: fadeInValue = false,
    fadeOut: fadeOutValue = false,
    timeWidth: timeWidthValue = 0.3,
    buff: buffValue = SMALL_BUFF,
    color: colorValue = PURE_YELLOW,
    strokeWidth: strokeWidthValue = 4,
    ...rest
  } = o;
  const fadeIn = fadeInValue ?? false;
  const fadeOut = fadeOutValue ?? false;
  const timeWidth = timeWidthValue ?? 0.3;
  const buff = buffValue ?? SMALL_BUFF;
  const color = colorValue ?? PURE_YELLOW;
  const strokeWidth = strokeWidthValue ?? 4;
  const options = {
    shape: frame != null && circleFrames.has(frame) ? ("circle" as const) : ("rectangle" as const),
    fadeIn,
    fadeOut,
    timeWidth,
    buff,
    color,
    strokeWidth,
  };
  return engineAnimation(Animation, engine.circumscribe(raw(mobject), options), mobject, rest, { rate: linear });
}

/** Shows and hides the mobject `blinks` times (Manim `Blink`): `timeOn` (0.5) seconds visible,
 * `timeOff` (0.5) hidden. With `hideAtEnd` it ends hidden. */
export function Blink(
  mobject: Mobject,
  opts: AnimationOptions & {
    timeOn?: number | null | undefined;
    timeOff?: number | null | undefined;
    blinks?: number | null | undefined;
    hideAtEnd?: boolean | null | undefined;
  } = {},
): Animation {
  const {
    timeOn: timeOnValue = 0.5,
    timeOff: timeOffValue = 0.5,
    blinks: blinksValue = 1,
    hideAtEnd: hideAtEndValue = false,
    ...rest
  } = opts;
  const timeOn = timeOnValue ?? 0.5;
  const timeOff = timeOffValue ?? 0.5;
  const blinks = blinksValue ?? 1;
  const hideAtEnd = hideAtEndValue ?? false;
  const on = (): Animation => UpdateFromFunc(mobject, (m) => m.setOpacity(1), { runTime: timeOn });
  const off = (): Animation => UpdateFromFunc(mobject, (m) => m.setOpacity(0), { runTime: timeOff });
  const steps = Array.from({ length: blinks }, () => [on(), off()]).flat();
  if (!hideAtEnd) steps.push(on());
  return Succession(...steps, rest);
}

// --- movement -------------------------------------------------------------------------

/** A homotopy: `(x, y, z, t) => [x, y]` (Manim's `(x, y, z, t) -> (x, y, z)`; `z` is 0). */
export type HomotopyFunc = (x: number, y: number, z: number, t: number) => readonly number[];

/** Manim `Homotopy`: every point moves by a function of its place and the time. */
export class HomotopyAnimation extends Animation {
  homotopy: HomotopyFunc = (x, y) => [x, y];
  /** Manim's `apply_function_kwargs`: the point that the homotopy is relative to. */
  applyFunctionKwargs: { aboutPoint?: Point | null | undefined; aboutEdge?: Point | null | undefined } = {};
  /** The function of the points at time `t` (Manim `function_at_time_t`), relative to
   * `aboutPoint` (the origin) or to the critical point `aboutEdge`. */
  functionAtTimeT(t: number): (p: Point) => Point {
    const { aboutPoint, aboutEdge } = this.applyFunctionKwargs;
    const o = aboutPoint ?? (aboutEdge == null ? ORIGIN : (this.mobject?.getCriticalPoint(aboutEdge) ?? ORIGIN));
    return (p) => {
      const r = this.homotopy(p[0] - o[0], p[1] - o[1], 0, t);
      return [(r[0] ?? p[0] - o[0]) + o[0], (r[1] ?? p[1] - o[1]) + o[1]];
    };
  }
  override interpolateSubmobject(submobject: Mobject, startingSubmobject: Mobject, alpha: number): this {
    const f = this.functionAtTimeT(alpha);
    submobject.setPoints(startingSubmobject.getPoints().map(f));
    return this;
  }
}

class SmoothedHomotopy extends HomotopyAnimation {
  override interpolateSubmobject(submobject: Mobject, startingSubmobject: Mobject, alpha: number): this {
    super.interpolateSubmobject(submobject, startingSubmobject, alpha);
    const anchors = submobject.getPoints().filter((_, i) => i % 4 === 0 || i % 4 === 3);
    const unique = anchors.filter((p, i) => i === 0 || norm(sub(p, anchors[i - 1] ?? p)) > 1e-9);
    if (unique.length > 1) submobject.setPointsSmoothly(unique);
    return this;
  }
}

/** Moves every point by `homotopy(x, y, z, t)` while `t` goes from 0 to 1 (Manim `Homotopy`; 3
 * seconds). */
export function Homotopy(
  homotopy: HomotopyFunc,
  mobject: Mobject,
  opts: AnimationOptions & {
    applyFunctionKwargs?:
      | { aboutPoint?: Point | null | undefined; aboutEdge?: Point | null | undefined }
      | null
      | undefined;
  } = {},
): HomotopyAnimation {
  const { applyFunctionKwargs: applyFunctionKwargsValue = {}, ...rest } = opts;
  const applyFunctionKwargs = applyFunctionKwargsValue ?? {};
  const a = new HomotopyAnimation(mobject, { runTime: 3, ...rest });
  a.homotopy = homotopy;
  a.applyFunctionKwargs = applyFunctionKwargs;
  return a;
}
/** `Homotopy` that keeps the curves smooth (Manim `SmoothedVectorizedHomotopy`). */
export function SmoothedVectorizedHomotopy(
  homotopy: HomotopyFunc,
  mobject: Mobject,
  opts: AnimationOptions = {},
): HomotopyAnimation {
  const a = new SmoothedHomotopy(mobject, { runTime: 3, ...opts });
  a.homotopy = homotopy;
  return a;
}
/** A wave passes along the mobject from left to right and moves its points in `direction` by
 * up to `amplitude` (Manim `ApplyWave`; 2 seconds). `waveFunc` (smooth) shapes the wave,
 * `timeWidth` (1) is its width and `ripples` (1) its number of ripples. */
export function ApplyWave(
  mobject: Mobject,
  opts: AnimationOptions & {
    direction?: Point | null | undefined;
    amplitude?: number | null | undefined;
    waveFunc?: RateFunc | null | undefined;
    timeWidth?: number | null | undefined;
    ripples?: number | null | undefined;
  } = {},
): HomotopyAnimation {
  const {
    direction: directionValue = UP,
    amplitude: amplitudeValue = 0.2,
    waveFunc: waveFuncValue = smooth,
    timeWidth: timeWidthValue = 1,
    ripples: ripplesValue = 1,
    ...rest
  } = opts;
  const direction = directionValue ?? UP;
  const amplitude = amplitudeValue ?? 0.2;
  const waveFunc = waveFuncValue ?? smooth;
  const timeWidth = timeWidthValue ?? 1;
  const ripples = ripplesValue ?? 1;
  const xMin = mobject.getLeft()[0];
  const xMax = mobject.getRight()[0];
  const n = norm(direction);
  const vect: Point = n === 0 ? ORIGIN : [(amplitude * direction[0]) / n, (amplitude * direction[1]) / n];
  const wave = (time: number): number => {
    let t = 1 - time;
    if (t >= 1 || t <= 0) return 0;
    const phases = ripples * 2;
    let phase = Math.trunc(t * phases);
    if (phase === 0) return waveFunc(t * phases);
    if (phase === phases - 1) {
      t -= phase / phases;
      return (1 - waveFunc(t * phases)) * (2 * (ripples % 2) - 1);
    }
    phase = Math.trunc((phase - 1) / 2);
    t -= (2 * phase + 1) / phases;
    return (1 - 2 * waveFunc(t * ripples)) * (1 - 2 * (phase % 2));
  };
  return Homotopy(
    (x, y, _z, t) => {
      const upper = mix(0, 1 + timeWidth, t);
      const lower = upper - timeWidth;
      const nudge = wave(unmix(lower, upper, unmix(xMin, xMax, x)));
      return [x + nudge * vect[0], y + nudge * vect[1]];
    },
    mobject,
    { runTime: 2, ...rest },
  );
}
/** `Homotopy` of a complex function `(z, t) => w`, with a complex number as `[re, im]` (Manim
 * `ComplexHomotopy`). */
export function ComplexHomotopy(
  complexHomotopy: (z: Point, t: number) => Point,
  mobject: Mobject,
  opts: AnimationOptions = {},
): HomotopyAnimation {
  return Homotopy((x, y, _z, t) => complexHomotopy([x, y], t), mobject, opts);
}

/** Manim `PhaseFlow`: the points flow along the vector field `function`. */
class PhaseFlowAnimation extends Animation {
  func: (p: Point) => Point = () => ORIGIN;
  virtualTime = 1;
  #last: number | undefined | null;
  override interpolateMobject(alpha: number): void {
    const t = this.rateFunc(alpha);
    const last = this.#last;
    this.#last = t;
    if (last == null) return;
    const dt = this.virtualTime * (t - last);
    this.mobject?.applyFunction((p) => {
      const v = this.func(p);
      return [p[0] + dt * v[0], p[1] + dt * v[1]];
    });
  }
}

/** Moves every point along the vector field `function` for `virtualTime` (Manim `PhaseFlow`;
 * rate `linear`). */
export function PhaseFlow(
  func: (p: Point) => Point,
  mobject: Mobject,
  opts: AnimationOptions & { virtualTime?: number | null | undefined } = {},
): Animation {
  const { virtualTime: virtualTimeValue = 1, ...rest } = opts;
  const virtualTime = virtualTimeValue ?? 1;
  const a = new PhaseFlowAnimation(mobject, { suspendMobjectUpdating: false, rateFunc: linear, ...rest });
  a.func = func;
  a.virtualTime = virtualTime;
  return a;
}

/** Manim `MoveAlongPath`: the center goes along the path. */
class AlongPath extends Animation {
  path: Mobject | undefined | null;
  override interpolateMobject(alpha: number): void {
    const p = this.path?.pointFromProportion(this.rateFunc(alpha));
    if (p != null) this.mobject?.moveTo(p);
  }
}

/** Moves the center of the mobject along `path` (Manim `MoveAlongPath`). */
export function MoveAlongPath(mobject: Mobject, path: Mobject, opts: AnimationOptions = {}): Animation {
  const a = new AlongPath(mobject, { suspendMobjectUpdating: false, ...opts });
  a.path = path;
  return a;
}

// --- numbers --------------------------------------------------------------------------

function checkDecimal(input: unknown): asserts input is DecimalNumberMobject {
  if (!(input instanceof DecimalNumberMobject)) {
    wrong("ChangingDecimal", "decimalMob must be a DecimalNumber", "make it with m.DecimalNumber or m.Integer");
  }
}

/** Manim `ChangingDecimal`: the number shows `numberUpdateFunc(alpha)`. */
export class ChangingDecimalAnimation extends Animation {
  numberUpdateFunc: (alpha: number) => number = () => 0;
  /** An error when the mobject is not a DecimalNumber (Manim `check_validity_of_input`). */
  checkValidityOfInput(decimalMob: unknown): void {
    checkDecimal(decimalMob);
  }
  override interpolateMobject(alpha: number): void {
    const m = this.mobject;
    if (m instanceof DecimalNumberMobject) m.setValue(this.numberUpdateFunc(this.rateFunc(alpha)));
  }
}

/** The number shows `numberUpdateFunc(alpha)` while alpha goes from 0 to 1 (Manim
 * `ChangingDecimal`). */
export function ChangingDecimal(
  decimalMob: DecimalNumberMobject,
  numberUpdateFunc: (alpha: number) => number,
  opts: AnimationOptions = {},
): ChangingDecimalAnimation {
  checkDecimal(decimalMob);
  const a = new ChangingDecimalAnimation(decimalMob, { suspendMobjectUpdating: false, ...opts });
  a.numberUpdateFunc = numberUpdateFunc;
  return a;
}
/** The number counts to `targetNumber` (Manim `ChangeDecimalToValue`). */
export function ChangeDecimalToValue(
  decimalMob: DecimalNumberMobject,
  targetNumber: number,
  opts: AnimationOptions = {},
): ChangingDecimalAnimation {
  checkDecimal(decimalMob);
  const start = decimalMob.getValue();
  return ChangingDecimal(decimalMob, (a) => mix(start, targetNumber, a), opts);
}

// --- rotation -------------------------------------------------------------------------

/** The options of Rotate and Rotating (Manim's keyword arguments). */
export type RotateOptions = TransformOptions & {
  aboutPoint?: Point | null | undefined;
  aboutEdge?: Point | null | undefined;
};

function aboutOf(
  mobject: Mobject,
  o: { aboutPoint?: Point | null | undefined; aboutEdge?: Point | null | undefined },
): Point {
  if (o.aboutPoint != null) return o.aboutPoint;
  return o.aboutEdge == null ? mobject.getCenter() : mobject.getCriticalPoint(o.aboutEdge);
}

/** Turns the mobject by `angle` about `aboutPoint`, or about the critical point `aboutEdge`, or
 * about its center (Manim `Rotate`). */
export function Rotate(mobject: Mobject, angle: number = PI, opts: RotateOptions = {}): TransformAnimation {
  const { aboutPoint, aboutEdge, ...rest } = opts;
  const about = aboutOf(mobject, {
    ...(aboutPoint == null ? {} : { aboutPoint }),
    ...(aboutEdge == null ? {} : { aboutEdge }),
  });
  return transformOf(
    engine.rotate(raw(mobject), angle, about),
    mobject,
    undefined,
    rest,
    {},
    {
      target: () => mobject.copy().rotate(angle, { aboutPoint: about }),
    },
  );
}

/** Manim `Rotating`: turns by `angle` over the run time. */
class RotatingAnimation extends Animation {
  angle = TAU;
  about: { aboutPoint?: Point | null | undefined; aboutEdge?: Point | null | undefined } = {};
  override interpolateMobject(alpha: number): void {
    const m = this.mobject;
    const start = this.startingMobject;
    if (m == null || start == null) return;
    m.become(start);
    m.rotate(this.rateFunc(alpha) * this.angle, { aboutPoint: aboutOf(m, this.about) });
  }
}

/** Turns the mobject by `angle` (TAU) over the run time (Manim `Rotating`; 5 seconds, rate
 * `linear`). */
export function Rotating(
  mobject: Mobject,
  opts: AnimationOptions & {
    angle?: number | null | undefined;
    aboutPoint?: Point | null | undefined;
    aboutEdge?: Point | null | undefined;
  } = {},
): Animation {
  const { angle: angleValue = TAU, aboutPoint, aboutEdge, ...rest } = opts;
  const angle = angleValue ?? TAU;
  const a = new RotatingAnimation(mobject, { runTime: 5, rateFunc: linear, ...rest });
  a.angle = angle;
  a.about = { ...(aboutPoint == null ? {} : { aboutPoint }), ...(aboutEdge == null ? {} : { aboutEdge }) };
  return a;
}

// --- specialized ----------------------------------------------------------------------

/** Rings of `mobject` spread out from `focalPoint` and fade (Manim `Broadcast`): `nMobs` (5)
 * copies, from `initialWidth` (0) and `initialOpacity` (1) to the size of the mobject and
 * `finalOpacity` (0); 3 seconds, `lagRatio` 0.2. */
export function Broadcast(
  mobject: Mobject,
  opts: AnimationOptions & {
    focalPoint?: Point | null | undefined;
    nMobs?: number | null | undefined;
    initialOpacity?: number | null | undefined;
    finalOpacity?: number | null | undefined;
    initialWidth?: number | null | undefined;
  } = {},
): Animation {
  const {
    focalPoint: focalPointValue = ORIGIN,
    nMobs: nMobsValue = 5,
    initialOpacity: initialOpacityValue = 1,
    finalOpacity: finalOpacityValue = 0,
    initialWidth: initialWidthValue = 0,
    remover: removerValue = true,
    lagRatio: lagRatioValue = 0.2,
    runTime: runTimeValue = 3,
    ...rest
  } = opts;
  const focalPoint = focalPointValue ?? ORIGIN;
  const nMobs = nMobsValue ?? 5;
  const initialOpacity = initialOpacityValue ?? 1;
  const finalOpacity = finalOpacityValue ?? 0;
  const initialWidth = initialWidthValue ?? 0;
  const remover = removerValue ?? true;
  const lagRatio = lagRatioValue ?? 0.2;
  const runTime = runTimeValue ?? 3;
  const filled = mobject.getFillOpacity() > 0;
  const setOpacity = (m: Mobject, o: number): void => {
    if (filled) m.setOpacity(o);
    else m.setStroke({ opacity: o });
  };
  const anims = Array.from({ length: nMobs }, () => {
    const mob = mobject.copy();
    setOpacity(mob, finalOpacity);
    mob.moveTo(focalPoint);
    mob.saveState();
    mob.scaleToFitWidth(Math.max(initialWidth, 1e-6));
    setOpacity(mob, initialOpacity);
    return Restore(mob, { remover });
  });
  return LaggedStart(...anims, { ...rest, lagRatio, runTime });
}

// --- speed ----------------------------------------------------------------------------

/** The `dt` of the updaters of `ChangeSpeed.addUpdater` while a ChangeSpeed plays. */
let speedDt: number | undefined | null;

/** Manim `ChangeSpeed`: plays `anim` at the speeds of `speedinfo`. */
export class ChangeSpeedAnimation extends Animation {
  anim: Animation | undefined | null;
  speedinfo: [number, number][] = [];
  /** The updaters of `addUpdater` get the changed `dt` while it plays. */
  affectsSpeedUpdaters = true;
  /** The run time of `anim` at speed 1. */
  animRunTime = 1;
  #t = 0;
  /** The run time of `anim` at speed 1, as a fraction (Manim `get_scaled_total_time`). */
  getScaledTotalTime(): number {
    let total = 0;
    let prev = 0;
    let speed = this.speedinfo[0]?.[1] ?? 1;
    for (const [node, final] of this.speedinfo.slice(1)) {
      total += (node - prev) * (2 / (speed + final));
      prev = node;
      speed = final;
    }
    return total;
  }
  /** Prepares `anim` (Manim `setup`): returns it. */
  setup(anim: Animation): Animation {
    return anim;
  }
  /** Adds an updater to `mobject` (Manim's class method `ChangeSpeed.add_updater`). While a
   * ChangeSpeed with `affectsSpeedUpdaters` plays, its `dt` follows the changed speed. */
  addUpdater(mobject: Mobject, updateFunction: (m: Mobject, dt: number) => void, callUpdater = false): void {
    mobject.addUpdater((m, dt) => updateFunction(m, speedDt ?? dt), { callUpdater, clock: "move" });
  }
  override begin(): void {
    this.anim?.begin();
  }
  override interpolate(alpha: number): void {
    const t = this.#warp(alpha);
    if (this.affectsSpeedUpdaters) speedDt = (t - this.#t) * this.animRunTime;
    this.#t = t;
    this.anim?.interpolate(t);
  }
  override updateMobjects(dt: number): void {
    this.anim?.updateMobjects(dt);
  }
  override finish(): void {
    speedDt = undefined;
    this.anim?.finish();
  }
  override cleanUpFromScene(scene: Scene): void {
    this.anim?.cleanUpFromScene(scene);
  }
  /** The progress of `anim` at progress `t` of this animation. */
  #warp(alpha: number): number {
    const t = this.rateFunc(alpha);
    const total = this.getScaledTotalTime();
    let time = 0;
    let prev = 0;
    let speed = this.speedinfo[0]?.[1] ?? 1;
    for (const [node, final] of this.speedinfo.slice(1)) {
      const dur = node - prev;
      const span = (2 / (speed + final)) * dur;
      if (t * total <= time + span + 1e-12) {
        const x = (total * t - time) / dur;
        return (((final ** 2 - speed ** 2) * x ** 2) / 4) * dur + speed * x * dur + prev;
      }
      time += span;
      prev = node;
      speed = final;
    }
    return 1;
  }
}

/** Plays `anim` with speeds that change: `speedinfo` maps a point of the animation (0 to 1)
 * to a speed, and the speed changes smoothly between them (Manim `ChangeSpeed`). */
export function ChangeSpeed(
  anim: Animation,
  speedinfo: Readonly<Record<number, number>>,
  opts: AnimationOptions & { affectsSpeedUpdaters?: boolean | null | undefined } = {},
): ChangeSpeedAnimation {
  const { affectsSpeedUpdaters: affectsSpeedUpdatersValue = true, ...rest } = opts;
  const affectsSpeedUpdaters = affectsSpeedUpdatersValue ?? true;
  const info = new Map(Object.entries(speedinfo).map(([k, v]) => [Number(k), v]));
  if (!info.has(0)) info.set(0, 1);
  if (!info.has(1)) info.set(1, [...info.entries()].toSorted((a, b) => a[0] - b[0]).at(-1)?.[1] ?? 1);
  const sorted = [...info.entries()].toSorted((a, b) => a[0] - b[0]);
  const runTime = anim.getRunTime();
  const a = new ChangeSpeedAnimation(anim.mobject, {
    rateFunc: anim.rateFunc,
    suspendMobjectUpdating: false,
    ...rest,
    runTime: 1,
  });
  a.anim = anim;
  a.speedinfo = sorted;
  a.affectsSpeedUpdaters = affectsSpeedUpdaters;
  a.animRunTime = runTime;
  anim.setRateFunc(linear);
  a.setRunTime(a.getScaledTotalTime() * runTime);
  return a;
}

// --- composition ----------------------------------------------------------------------

/** Manim `AnimationGroup`, `LaggedStart` and `Succession`: the animations and their timings. */
export class AnimationGroupAnimation extends Animation {
  /** The animations of the group, in order. */
  animations: Animation[] = [];
  /** The mobject of the group (Manim `group`). */
  group: Mobject | undefined | null;
  /** Each animation's run time when the group was made. */
  runTimes: number[] = [];
  override getAllMobjects(): Mobject[] {
    return this.group == null ? [] : [this.group];
  }
  /** The run time of the group: `runTime`, or the end of its last animation (Manim
   * `init_run_time`). */
  initRunTime(runTime?: number | null | undefined): number {
    const timings = this.buildAnimationsWithTimings();
    const end = Math.max(0, ...timings.map(([, , e]) => e));
    if (runTime != null) this.setRunTime(runTime);
    return runTime ?? end;
  }
  /** Each animation with its start and end in seconds (Manim `build_animations_with_timings`):
   * each starts when the one before it is `lagRatio` done. */
  buildAnimationsWithTimings(): [Animation, number, number][] {
    let start = 0;
    return this.animations.map((anim, i) => {
      const length = this.runTimes[i] ?? 1;
      const timing: [Animation, number, number] = [anim, start, start + length];
      start += length * this.lagRatio;
      return timing;
    });
  }
}

function groupOf(
  label: string,
  items: readonly Animations[],
  o: (AnimationOptions & { group?: Mobject | null | undefined }) | null | undefined,
  make: (raws: RawAnimation[]) => RawAnimation,
  lagRatio: number,
): AnimationGroupAnimation {
  const list = animationList(items);
  const runTimes = list.map((a) => a.getRunTime());
  const { group, ...rest } = o ?? {};
  const members = list.map((a) => a.mobject).filter((x): x is Mobject => x != null);
  const a = engineAnimation(AnimationGroupAnimation, make(animations(label, items)), undefined, rest, {
    rate: linear,
    lagRatio,
  });
  a.animations = list;
  a.runTimes = runTimes;
  a.group = group ?? VGroup(members);
  return a;
}

/** The options of AnimationGroup (Manim's keyword arguments). */
export type AnimationGroupOptions = AnimationOptions & { group?: Mobject | null | undefined };

/** Plays animations together (Manim `AnimationGroup`; `lagRatio` 0, rate `linear` over the
 * group). */
export function AnimationGroup(...args: (Animations | AnimationGroupOptions)[]): AnimationGroupAnimation {
  const [items, o = {}] = split<Animations, AnimationGroupOptions>(args);
  return groupOf("AnimationGroup", items, o, (raws) => engine.animationGroup(raws), 0);
}
/** Starts each animation when the one before it is `lagRatio` (0.05) done (Manim `LaggedStart`). */
export function LaggedStart(...args: (Animations | AnimationGroupOptions)[]): AnimationGroupAnimation {
  const [items, o = {}] = split<Animations, AnimationGroupOptions>(args);
  const { lagRatio: lagRatioValue = 0.05, ...rest } = o ?? {};
  const lagRatio = lagRatioValue ?? 0.05;
  const a = groupOf("LaggedStart", items, rest, (raws) => engine.laggedStart(raws, lagRatio), lagRatio);
  a.lagRatio = lagRatio;
  return a;
}
/** Plays the animations one after another (Manim `Succession`; `lagRatio` 1). */
export function Succession(...args: (Animations | AnimationGroupOptions)[]): AnimationGroupAnimation {
  const [items, o = {}] = split<Animations, AnimationGroupOptions>(args);
  const { lagRatio: _lag, ...rest } = o ?? {};
  return groupOf("Succession", items, rest, (raws) => engine.succession(raws), 1);
}
/** `LaggedStart` of `animationClass(...argCreator(sub))` for each submobject of `mobject`
 * (Manim `LaggedStartMap`; 2 seconds). */
export function LaggedStartMap(
  animationClass: (...args: never[]) => Animation,
  mobject: Mobject,
  opts: AnimationGroupOptions & { argCreator?: ((m: Mobject) => unknown[]) | null | undefined } = {},
): AnimationGroupAnimation {
  const { argCreator: argCreatorValue = (m: Mobject) => [m], runTime: runTimeValue = 2, ...rest } = opts;
  const argCreator = argCreatorValue ?? ((m: Mobject) => [m]);
  const runTime = runTimeValue ?? 2;
  const anims = mobject.submobjects.map((part) => {
    const made: unknown = Reflect.apply(animationClass, undefined, argCreator(part));
    if (!(made instanceof Animation)) {
      return wrong("LaggedStartMap", "animationClass must return an Animation", "give an animation such as m.FadeIn");
    }
    return made;
  });
  return LaggedStart(...anims, { ...rest, runTime });
}

/** Holds the picture for `runTime` seconds, as an animation (Manim `Wait`): a pause in a
 * `Succession`. */
export function Wait(
  runTime = 1,
  opts: AnimationOptions & { frozenFrame?: boolean | null | undefined } = {},
): Animation {
  const { frozenFrame: _frozen, ...rest } = opts;
  return engineAnimation(Animation, engine.wait(), undefined, { ...rest, runTime }, { rate: linear });
}

/** Adds the mobjects to the stage, at once (Manim `Add`; run time 0). */
export function Add(...args: (Mobject | AnimationOptions)[]): Animation {
  const [items, o = {}] = split<Mobject, AnimationOptions>(args);
  const first = items[0];
  const mob = items.length === 1 && first != null ? first : VGroup(items);
  return new Animation(mob, { runTime: 0, introducer: true, ...o });
}

// --- matching parts -------------------------------------------------------------------

/** The options of TransformMatchingTex and TransformMatchingShapes (Manim's keyword arguments). */
export type TransformMatchingOptions = TransformOptions & {
  /** The parts with no match morph into each other, as one group, instead of fading. */
  transformMismatches?: boolean | null | undefined;
  /** The parts with no match `FadeTransformPieces` into each other. */
  fadeTransformMismatches?: boolean | null | undefined;
  /** A source key and a target key whose parts `FadeTransformPieces` into each other. */
  keyMap?: Readonly<Record<string, string>> | null | undefined;
};

/** Manim's `TransformMatchingShapes` and `TransformMatchingTex`: the parts and their keys. */
export class TransformMatchingAnimation extends TransformAnimation {
  #tex = false;
  /** The parts of `mobject` that match (Manim `get_mobject_parts`): the submobjects of a
   * formula, or the family members with points. */
  getMobjectParts(mobject: Mobject): Mobject[] {
    return this.#tex ? mobject.submobjects : withPoints(mobject);
  }
  /** The key of a part (Manim `get_mobject_key`): its LaTeX, or its shape. */
  getMobjectKey(mobject: Mobject): string {
    if (!this.#tex) return shapeKey(mobject);
    for (const f of [this.mobject, this.targetMobject]) {
      if (f == null || !("texStrings" in f)) continue;
      const i = f.submobjects.indexOf(mobject);
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- checked: the formula has texStrings
      if (i >= 0) return (f as MathTexMobject).texStrings[i] ?? "";
    }
    return "";
  }
  static tex(a: TransformMatchingAnimation): void {
    a.#tex = true;
  }
}

/** Manim's key of `TransformMatchingShapes`: the own points, centred, at height 1, rounded to
 * 3 decimals. */
function shapeKey(m: Mobject): string {
  const points = m.getPoints();
  if (points.length === 0) return "";
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const center = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  const height = Math.max(...ys) - Math.min(...ys);
  const k = height > 1e-9 ? 1 / height : 1;
  const round = (x: number): number => Math.round(x * k * 1000) / 1000 + 0;
  return points
    .map((p) => `${String(round(p[0] - (center[0] ?? 0)))},${String(round(p[1] - (center[1] ?? 0)))}`)
    .join(";");
}

function mismatchMode(o: TransformMatchingOptions): "fade" | "transform" | "fade-transform" {
  if (o.transformMismatches === true) return "transform";
  return o.fadeTransformMismatches === true ? "fade-transform" : "fade";
}

/** All the parts with one LaTeX morph, as one group, into the parts with that LaTeX; the
 * others fade, and the source ones move toward the target ones; at the end `targetMobject`
 * takes the place of `mobject` (Manim `TransformMatchingTex`). */
export function TransformMatchingTex(
  mobject: MathTexMobject,
  targetMobject: MathTexMobject,
  opts: TransformMatchingOptions = {},
): TransformMatchingAnimation {
  const { transformMismatches: _t, fadeTransformMismatches: _f, keyMap: keyMapValue = {}, ...rest } = opts;
  const keyMap = keyMapValue ?? {};
  const handle = engine.transformMatching(
    raw(mobject),
    raw(targetMobject),
    [...mobject.texStrings],
    [...targetMobject.texStrings],
    Object.entries(keyMap),
    mismatchMode(opts),
  );
  const a = engineAnimation(TransformMatchingAnimation, handle, mobject, rest, {});
  TransformMatchingAnimation.tex(a);
  a.targetMobject = targetMobject;
  a.replaceMobjectWithTargetInScene = true;
  a.pathArc = rest.pathArc ?? 0;
  return a;
}
/** All the parts with one shape (the same points after each is centred and scaled to height
 * 1) morph, as one group, into the parts with that shape; the others fade; at the end `targetMobject` takes the place of
 * `mobject` (Manim `TransformMatchingShapes`). */
export function TransformMatchingShapes(
  mobject: Mobject,
  targetMobject: Mobject,
  opts: TransformMatchingOptions = {},
): TransformMatchingAnimation {
  const { transformMismatches: _t, fadeTransformMismatches: _f, keyMap: keyMapValue = {}, ...rest } = opts;
  const keyMap = keyMapValue ?? {};
  const handle = engine.transformMatchingShapes(
    raw(mobject),
    raw(targetMobject),
    Object.entries(keyMap),
    mismatchMode(opts),
  );
  const a = engineAnimation(TransformMatchingAnimation, handle, mobject, rest, {});
  a.targetMobject = targetMobject;
  a.replaceMobjectWithTargetInScene = true;
  a.pathArc = rest.pathArc ?? 0;
  return a;
}

// --- updaters -------------------------------------------------------------------------

/** An error when `method` is not a method of a Mobject (Manim `assert_is_mobject_method`). */
export function assertIsMobjectMethod(method: unknown): asserts method is BoundMethod {
  checkMethod("assertIsMobjectMethod", method);
}
/** Calls `method(...args)` on its Mobject on every frame (Manim `always`):
 * `m.always(label.nextTo, dot, m.UP)`. Returns the Mobject. */
export function always(method: (...args: never[]) => unknown, ...args: unknown[]): Mobject {
  checkMethod("always", method);
  const self = method[METHOD_SELF];
  const f = method[METHOD_FUNC];
  return self.addUpdater((m) => {
    Reflect.apply(f, m, args);
  });
}
/** Calls `method(...argGenerators.map((g) => g()))` on its Mobject on every frame (Manim
 * `f_always`). Returns the Mobject. */
export function fAlways(method: (...args: never[]) => unknown, ...argGenerators: (() => unknown)[]): Mobject {
  checkMethod("fAlways", method);
  const self = method[METHOD_SELF];
  const f = method[METHOD_FUNC];
  return self.addUpdater((m) => {
    Reflect.apply(
      f,
      m,
      argGenerators.map((g) => g()),
    );
  });
}
/** Moves the mobject by `rate` units a second in `direction` (Manim `always_shift`). */
export function alwaysShift(mobject: Mobject, direction: Point = RIGHT, rate = 0.1): Mobject {
  const n = norm(direction);
  const unit: Point = n === 0 ? ORIGIN : [direction[0] / n, direction[1] / n];
  return mobject.addUpdater((m, dt) => m.shift(mul(unit, dt * rate)));
}
/** Turns the mobject by `rate` radians a second (Manim `always_rotate`; 20°). */
export function alwaysRotate(
  mobject: Mobject,
  rate = 20 * DEGREES,
  opts: { aboutPoint?: Point | null | undefined } = {},
): Mobject {
  return mobject.addUpdater((m, dt) => m.rotate(dt * rate, opts));
}
/** Plays `animation` in an updater of its mobject, from now, after `delay` seconds (Manim
 * `turn_animation_into_updater`). With `cycle`, it starts again at its end. Returns the mobject. */
export function turnAnimationIntoUpdater(
  animation: Animation,
  opts: { cycle?: boolean | null | undefined; delay?: number | null | undefined } = {},
): Mobject {
  const { cycle: cycleValue = false, delay: delayValue = 0 } = opts;
  const cycle = cycleValue ?? false;
  const delay = delayValue ?? 0;
  const mobject = animation.mobject;
  if (mobject == null) {
    return wrong("turnAnimationIntoUpdater", "the animation has no mobject", "give an animation of one mobject");
  }
  animation.suspendMobjectUpdating = false;
  animation.begin();
  let total = -(delay ?? 0);
  const update = (m: Mobject, dt: number): void => {
    if (total >= 0) {
      const runTime = animation.getRunTime();
      if (runTime <= 0) {
        animation.interpolate(1);
        animation.updateMobjects(dt);
        animation.finish();
        m.removeUpdater(update);
        return;
      }
      const ratio = total / runTime;
      const alpha = cycle ? ratio % 1 : Math.min(1, Math.max(0, ratio));
      if (!cycle && alpha >= 1) {
        animation.finish();
        m.removeUpdater(update);
        return;
      }
      animation.interpolate(alpha);
      animation.updateMobjects(dt);
    }
    total += dt;
  };
  return mobject.addUpdater(update);
}
/** `turnAnimationIntoUpdater` with `cycle` (Manim `cycle_animation`). */
export function cycleAnimation(animation: Animation, opts: { delay?: number | null | undefined } = {}): Mobject {
  return turnAnimationIntoUpdater(animation, { ...opts, cycle: true });
}

/** Manim `UpdateFromFunc` and `UpdateFromAlphaFunc`. */
export class UpdateFromFuncAnimation extends Animation {
  updateFunction: (m: Mobject, alpha: number) => void = () => undefined;
  withAlpha = false;
  override interpolateMobject(alpha: number): void {
    const m = this.mobject;
    if (m == null) return;
    if (this.withAlpha) this.updateFunction(m, this.rateFunc(alpha));
    else this.updateFunction(m, alpha);
  }
}

/** Calls `updateFunction(mobject)` on every frame of the animation (Manim `UpdateFromFunc`). */
export function UpdateFromFunc(
  mobject: Mobject,
  updateFunction: (m: Mobject) => void,
  opts: AnimationOptions = {},
): UpdateFromFuncAnimation {
  const a = new UpdateFromFuncAnimation(mobject, { suspendMobjectUpdating: false, ...opts });
  a.updateFunction = (m) => {
    updateFunction(m);
  };
  return a;
}
/** Calls `updateFunction(mobject, alpha)` on every frame, with the progress after the rate
 * function (Manim `UpdateFromAlphaFunc`). */
export function UpdateFromAlphaFunc(
  mobject: Mobject,
  updateFunction: (m: Mobject, alpha: number) => void,
  opts: AnimationOptions = {},
): UpdateFromFuncAnimation {
  const a = new UpdateFromFuncAnimation(mobject, { suspendMobjectUpdating: false, ...opts });
  a.updateFunction = updateFunction;
  a.withAlpha = true;
  return a;
}
/** Keeps the mobject at the same offset from `trackedMobject` during the animation (Manim
 * `MaintainPositionRelativeTo`). */
export function MaintainPositionRelativeTo(
  mobject: Mobject,
  trackedMobject: Mobject,
  opts: AnimationOptions = {},
): Animation {
  const diff = sub(mobject.getCenter(), trackedMobject.getCenter());
  return UpdateFromFunc(
    mobject,
    (m) => {
      const target = trackedMobject.getCenter();
      const at = m.getCenter();
      m.shift([target[0] - at[0] + diff[0], target[1] - at[1] + diff[1]]);
    },
    { suspendMobjectUpdating: true, ...opts },
  );
}

// --- changing mobjects ----------------------------------------------------------------

/** Manim `AnimatedBoundary`: two copies of the outline of a mobject that draw and fade in
 * turn, in `colors`. */
export class AnimatedBoundaryMobject extends Mobject {
  vmobject: Mobject | undefined | null;
  colors: Color[] = [];
  maxStrokeWidth = 3;
  cycleRate = 0.5;
  backAndForth = true;
  drawRateFunc: RateFunc = smooth;
  fadeRateFunc: RateFunc = smooth;
  totalTime = 0;
  /** Draws and fades the two copies at the time after `dt` more seconds (Manim
   * `update_boundary_copies`). */
  updateBoundaryCopies(dt: number): void {
    const time = this.totalTime * this.cycleRate;
    const [growing, fading] = this.submobjects;
    const vmobject = this.vmobject;
    if (growing == null || fading == null || vmobject == null || this.colors.length === 0) return;
    const n = this.colors.length;
    const index = Math.floor(time % n);
    const alpha = time % 1;
    const draw = this.drawRateFunc(alpha);
    const fade = this.fadeRateFunc(alpha);
    const bounds: [number, number] = this.backAndForth && Math.floor(time) % 2 === 1 ? [1 - draw, 1] : [0, draw];
    this.fullFamilyBecomePartial(growing, vmobject, ...bounds);
    growing.setStroke(this.colors[index], { width: this.maxStrokeWidth });
    if (time >= 1) {
      this.fullFamilyBecomePartial(fading, vmobject, 0, 1);
      fading.setStroke(this.colors[(index - 1 + n) % n], { width: (1 - fade) * this.maxStrokeWidth });
    }
    this.totalTime += dt;
  }
  /** Each family member of `mob1` takes the part from `a` to `b` of the member of `mob2`
   * (Manim `full_family_become_partial`). */
  fullFamilyBecomePartial(mob1: Mobject, mob2: Mobject, a: number, b: number): this {
    const f1 = withPoints(mob1);
    const f2 = withPoints(mob2);
    f1.forEach((m, i) => {
      const other = f2[i];
      if (other != null) becomePartial(m, other, a, b);
    });
    return this;
  }
}

/** The outline of `vmobject`, drawn again and again in the colours of `colors` (Manim
 * `AnimatedBoundary`). Add it to the scene; its updater runs it. */
export function AnimatedBoundary(
  vmobject: Mobject,
  opts: {
    colors?: readonly Color[] | null | undefined;
    maxStrokeWidth?: number | null | undefined;
    cycleRate?: number | null | undefined;
    backAndForth?: boolean | null | undefined;
    drawRateFunc?: RateFunc | null | undefined;
    fadeRateFunc?: RateFunc | null | undefined;
  } = {},
): AnimatedBoundaryMobject {
  const copies = [0, 1].map(() => vmobject.copy().setStroke({ width: 0 }).setFill({ opacity: 0 }));
  const b = new AnimatedBoundaryMobject(raw(VGroup(copies)).copy());
  b.vmobject = vmobject;
  b.colors = [...(opts.colors ?? [BLUE_D, BLUE_B, BLUE_E, GREY_BROWN])];
  b.maxStrokeWidth = opts.maxStrokeWidth ?? 3;
  b.cycleRate = opts.cycleRate ?? 0.5;
  b.backAndForth = opts.backAndForth ?? true;
  b.drawRateFunc = opts.drawRateFunc ?? smooth;
  b.fadeRateFunc = opts.fadeRateFunc ?? smooth;
  // It follows `vmobject`, which the move changes: the move clock.
  return b.addUpdater(
    (m, dt) => {
      m.updateBoundaryCopies(dt);
    },
    { clock: "move" },
  );
}

/** Manim `TracedPath`: a path that follows a point. */
export class TracedPathMobject extends Mobject {
  tracedPointFunc: () => Point = () => ORIGIN;
  dissipatingTime: number | undefined | null;
  time: number | undefined | null;
  /** Adds the point of `tracedPointFunc` to the path (Manim `update_path`). */
  // oxlint-disable-next-line no-unused-vars -- Manim's signature: the updater passes the path itself
  updatePath(mob: Mobject, dt: number): void {
    const p = this.tracedPointFunc();
    const points = this.getPoints();
    const last = points.at(-1) ?? p;
    const curve: Point[] = [
      last,
      [mix(last[0], p[0], 1 / 3), mix(last[1], p[1], 1 / 3)],
      [mix(last[0], p[0], 2 / 3), mix(last[1], p[1], 2 / 3)],
      p,
    ];
    let next = [...points, ...curve];
    if (this.dissipatingTime != null && this.time != null) {
      this.time += dt;
      if (this.time - 1 > this.dissipatingTime) next = next.slice(4);
    }
    this.setPoints(next);
  }
}

/** A line that follows the point that `tracedPointFunc` gives on every frame (Manim
 * `TracedPath`). With `dissipatingTime`, the oldest part goes after that many seconds. */
export function TracedPath(
  tracedPointFunc: () => Point,
  opts: {
    strokeWidth?: number | null | undefined;
    strokeColor?: Color | null | undefined;
    dissipatingTime?: number | null | undefined;
  } = {},
): TracedPathMobject {
  const { strokeWidth: strokeWidthValue = 2, strokeColor: strokeColorValue = ink(), dissipatingTime } = opts;
  const strokeWidth = strokeWidthValue ?? 2;
  const strokeColor = strokeColorValue ?? ink();
  const start = Line(tracedPointFunc(), tracedPointFunc()).setStroke(strokeColor, { width: strokeWidth });
  const path = new TracedPathMobject(raw(start).copy());
  path.setPoints([]);
  path.tracedPointFunc = tracedPointFunc;
  path.dissipatingTime = dissipatingTime;
  path.time = dissipatingTime == null ? undefined : 1;
  // It follows a point that the move changes: the move clock.
  return path.addUpdater(
    (m, dt) => {
      m.updatePath(m, dt);
    },
    { clock: "move" },
  );
}
