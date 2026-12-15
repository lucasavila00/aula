// Manim CE's vector fields: VectorField, ArrowVectorField and StreamLines. A vector field is a
// function from a point to a vector. StreamLines traces agents that move with the field, and
// its flow animation runs on an updater, as in Manim.
import {
  type Animation,
  type AnimationOptions,
  type RateFunc,
  FRAME_HEIGHT,
  FRAME_WIDTH,
  Mobject,
  polyline,
  add,
  easeOutSine,
  linear,
  mul,
  norm,
  raw,
  wrong,
  YELLOW,
} from "./engine.ts";
import type { Color, Point, Mobject as RawMobject } from "aula-engine";
import { AnimationGroup, Create, Succession, UpdateFromAlphaFunc } from "./animations.ts";
import { BLUE_E, GREEN, RED } from "./colors-palette.ts";
import { type ParsableManimColor, colorToRgb, colorToRgba, interpolateColor, rgbToColor } from "./colors.ts";
import { partialPoints } from "./curves.ts";
import { engine } from "aula-engine";
import { type ArrowSettings, Vector } from "./geometry.ts";
import { sigmoid } from "./utils.ts";

/** A vector field: the vector at each point. */
export type VectorFunction = (p: Point) => Point;

/** Manim's `DEFAULT_SCALAR_FIELD_COLORS`. */
const DEFAULT_COLORS: readonly Color[] = [BLUE_E, GREEN, YELLOW, RED];

/** The options of VectorField (Manim's keyword arguments). */
export interface VectorFieldOptions {
  /** One colour for the whole field. Without it, the colour comes from `colorScheme`. */
  color?: ParsableManimColor | null | undefined;
  /** A number for each vector, for the colour gradient (default: its length). */
  colorScheme?: ((v: Point) => number) | null | undefined;
  minColorSchemeValue?: number | null | undefined;
  maxColorSchemeValue?: number | null | undefined;
  colors?: readonly ParsableManimColor[] | null | undefined;
}

/** Manim's `VectorField.shift_func`: the field moved by `shiftVector`. */
function shiftFunc(func: VectorFunction, shiftVector: Point): VectorFunction {
  return (p) => func([p[0] - shiftVector[0], p[1] - shiftVector[1]]);
}
/** Manim's `VectorField.scale_func`: the field with its points scaled by `scalar`. */
function scaleFunc(func: VectorFunction, scalar: number): VectorFunction {
  return (p) => func(mul(p, scalar));
}

/** A small seeded generator (mulberry32), so a field looks the same in each build. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The settings of a field's colours. */
interface Coloring {
  func: VectorFunction;
  single: Color | undefined | null;
  scheme: (v: Point) => number;
  min: number;
  max: number;
  colors: Color[];
}

/** A vector field: Manim's `VectorField`. It has no picture of its own; it moves mobjects. */
export class VectorFieldMobject extends Mobject {
  #c: Coloring;

  /** Sets the field and its colours (Manim `VectorField.__init__`). */
  /** @internal */
  constructor(handle: RawMobject, func: VectorFunction, opts: VectorFieldOptions) {
    super(handle);
    const {
      color,
      colorScheme: colorSchemeValue = norm,
      minColorSchemeValue: minColorSchemeValueValue = 0,
      maxColorSchemeValue: maxColorSchemeValueValue = 2,
      colors: colorsValue = DEFAULT_COLORS,
    } = opts;
    const colorScheme = colorSchemeValue ?? norm;
    const minColorSchemeValue = minColorSchemeValueValue ?? 0;
    const maxColorSchemeValue = maxColorSchemeValueValue ?? 2;
    const colors = colorsValue ?? DEFAULT_COLORS;
    this.#c = {
      func,
      single: color == null ? undefined : rgbToColor(colorToRgb(color)),
      scheme: colorScheme,
      min: minColorSchemeValue,
      max: maxColorSchemeValue,
      colors: colors.map((c) => rgbToColor(colorToRgb(c))),
    };
  }
  #movement: ((m: Mobject, dt: number) => void) | undefined | null;

  /** The field (Manim `func`). */
  get func(): VectorFunction {
    return this.#c.func;
  }
  /** True when `color` was given (Manim `single_color`). */
  get singleColor(): boolean {
    return this.#c.single != null;
  }
  override copy(): VectorFieldMobject {
    return this.copyField(new VectorFieldMobject(raw(this).copy(), this.func, {}));
  }
  /** Gives `to`, a copy of the node, the field and the colours of this one. */
  protected copyField<T extends VectorFieldMobject>(to: T): T {
    to.#c = this.#c;
    return to;
  }
  /** The colour of the field at `pos` (Manim `pos_to_color`). */
  posToColor(pos: Point): Color {
    const { single, scheme, min, max, colors } = this.#c;
    if (single != null) return single;
    const value = Math.min(Math.max(scheme(this.#c.func(pos)), min), max);
    let alpha = max === min ? 0 : ((value - min) / (max - min)) * (colors.length - 1);
    const c1 = colors[Math.floor(alpha)] ?? YELLOW;
    const c2 = colors[Math.min(Math.floor(alpha + 1), colors.length - 1)] ?? c1;
    alpha %= 1;
    return interpolateColor(c1, c2, alpha);
  }
  /** `func` moved by `shiftVector` (Manim `shift_func`). Also `m.VectorField.shiftFunc`. */
  shiftFunc(func: VectorFunction, shiftVector: Point): VectorFunction {
    return shiftFunc(func, shiftVector);
  }
  /** `func` with its points scaled by `scalar` (Manim `scale_func`). Also `m.VectorField.scaleFunc`. */
  scaleFunc(func: VectorFunction, scalar: number): VectorFunction {
    return scaleFunc(func, scalar);
  }
  /** Maps each point of the field through `coordinateSystem.coordsToPoint` (Manim
   * `fit_to_coordinate_system`). */
  fitToCoordinateSystem(coordinateSystem: { coordsToPoint(x: number, y: number): Point }): this {
    return this.applyFunction((p) => coordinateSystem.coordsToPoint(p[0], p[1]));
  }
  /** Moves `mob` along the field for time `dt`, in `substeps` Runge-Kutta steps (Manim
   * `nudge`). With `pointwise`, each point of `mob` moves; else its centre. */
  nudge(mob: Mobject, dt = 1, substeps = 1, pointwise = false): this {
    const f = this.#c.func;
    const h = dt / substeps;
    const rk = (p: Point): Point => {
      const k1 = f(p);
      const k2 = f(add(p, mul(k1, h / 2)));
      const k3 = f(add(p, mul(k2, h / 2)));
      const k4 = f(add(p, mul(k3, h)));
      return mul(add(add(k1, mul(k2, 2)), add(mul(k3, 2), k4)), h / 6);
    };
    for (let i = 0; i < substeps; i++) {
      if (pointwise) mob.applyFunction((p) => add(p, rk(p)));
      else mob.shift(rk(mob.getCenter()));
    }
    return this;
  }
  /** Nudges each submobject (Manim `nudge_submobjects`). */
  nudgeSubmobjects(dt = 1, substeps = 1, pointwise = false): this {
    for (const mob of this.submobjects) this.nudge(mob, dt, substeps, pointwise);
    return this;
  }
  /** An updater that moves a mobject along the field at `speed` (Manim `get_nudge_updater`). */
  getNudgeUpdater(speed = 1, pointwise = false): (mob: Mobject, dt: number) => void {
    return (mob, dt) => {
      this.nudge(mob, dt * speed, 1, pointwise);
    };
  }
  /** Moves the submobjects along the field on every frame (Manim `start_submobject_movement`). */
  startSubmobjectMovement(speed = 1, pointwise = false): this {
    this.stopSubmobjectMovement();
    const updater = (_m: Mobject, dt: number): void => {
      this.nudgeSubmobjects(dt * speed, 1, pointwise);
    };
    this.#movement = updater;
    return this.addUpdater(updater);
  }
  /** Stops the movement of `startSubmobjectMovement` (Manim `stop_submobject_movement`). */
  stopSubmobjectMovement(): this {
    if (this.#movement != null) this.removeUpdater(this.#movement);
    this.#movement = undefined;
    return this;
  }
  /** A function from values to `[r, g, b, a]` colours of the gradient of `colors` from `start`
   * to `end` (Manim `get_vectorized_rgba_gradient_function`). */
  getVectorizedRgbaGradientFunction(
    start: number,
    end: number,
    colors: readonly ParsableManimColor[],
  ): (values: readonly number[], opacity?: number | null | undefined) => [number, number, number, number][] {
    const list = colors.map((c) => rgbToColor(colorToRgb(c)));
    return (values, opacity = 1) =>
      values.map((v) => {
        const alpha = Math.min(Math.max(end === start ? 0 : (v - start) / (end - start), 0), 1);
        const scaled = alpha * (list.length - 1);
        const i = Math.floor(scaled);
        const c = interpolateColor(list[i] ?? YELLOW, list[Math.min(i + 1, list.length - 1)] ?? YELLOW, scaled % 1);
        const [r, g, b] = colorToRgba(c);
        return [r, g, b, opacity ?? 1];
      });
  }
}

/** A vector field with no picture (Manim `VectorField`): `VectorField(func, opts)`. */
export const VectorField = Object.assign(
  function VectorField(func: VectorFunction, opts: VectorFieldOptions = {}): VectorFieldMobject {
    return new VectorFieldMobject(engine.vGroup([]), func, opts);
  },
  {
    /** `func` moved by `shiftVector` (Manim `shift_func`). */
    shiftFunc: (func: VectorFunction, shiftVector: Point): VectorFunction => shiftFunc(func, shiftVector),
    /** `func` with its points scaled by `scalar` (Manim `scale_func`). */
    scaleFunc: (func: VectorFunction, scalar: number): VectorFunction => scaleFunc(func, scalar),
  },
);

/** `[min, max]` or `[min, max, step]` of a field (the step defaults to 0.5). */
export type FieldRange = readonly [number, number] | readonly [number, number, number];

/** Manim's field ranges: the frame by default, the step 0.5, and the end included. */
function fieldRanges(
  xRange: FieldRange | undefined | null,
  yRange: FieldRange | undefined | null,
): [number[], number[]] {
  const full = (r: FieldRange | undefined | null, half: number): number[] => {
    const [lo, hi, d = 0.5] = r ?? [Math.floor(-half), Math.ceil(half)];
    const n = Math.max(0, Math.ceil((hi + d - lo) / d));
    return Array.from({ length: n }, (_, i) => lo + i * d);
  };
  return [full(xRange, FRAME_WIDTH / 2), full(yRange, FRAME_HEIGHT / 2)];
}

/** The options of ArrowVectorField (Manim's keyword arguments). */
export interface ArrowVectorFieldOptions extends VectorFieldOptions {
  xRange?: FieldRange | null | undefined;
  yRange?: FieldRange | null | undefined;
  /** The length of the arrow of a vector of length `norm` (default `0.45 * sigmoid(norm)`). */
  lengthFunc?: ((norm: number) => number) | null | undefined;
  opacity?: number | null | undefined;
  /** The options of each Vector. */
  vectorConfig?: ArrowSettings | null | undefined;
}

/** A field of arrows: Manim's `ArrowVectorField`. */
export class ArrowVectorFieldMobject extends VectorFieldMobject {
  lengthFunc: (norm: number) => number = (n) => 0.45 * sigmoid(n);
  vectorConfig: ArrowSettings = {};

  override copy(): ArrowVectorFieldMobject {
    const c = this.copyField(new ArrowVectorFieldMobject(raw(this).copy(), this.func, {}));
    c.lengthFunc = this.lengthFunc;
    c.vectorConfig = this.vectorConfig;
    return c;
  }
  /** The arrow of the field at `point` (Manim `get_vector`). A vector that is not finite gives
   * a zero vector. With no point, the vector of the own path, as on every Mobject. */
  override getVector(): Point;
  override getVector(point: Point): Mobject;
  override getVector(point?: Point | null | undefined): Point | Mobject {
    if (point == null) return super.getVector();
    let output = this.func(point);
    const n = norm(output);
    const defined = Number.isFinite(n);
    if (!defined) output = [0, 0];
    else if (n !== 0) output = mul(output, this.lengthFunc(n) / n);
    const v = Vector(output, this.vectorConfig).shift(point);
    if (defined) v.setColor(this.posToColor(point));
    return v;
  }
}

/** Arrows of `func` on a grid (Manim `ArrowVectorField`): `ArrowVectorField(func, { xRange, yRange })`. */
export function ArrowVectorField(func: VectorFunction, opts: ArrowVectorFieldOptions = {}): ArrowVectorFieldMobject {
  const {
    xRange,
    yRange,
    lengthFunc,
    opacity: opacityValue = 1,
    vectorConfig: vectorConfigValue = {},
    ...field
  } = opts;
  const opacity = opacityValue ?? 1;
  const vectorConfig = vectorConfigValue ?? {};
  const f = new ArrowVectorFieldMobject(engine.vGroup([]), func, field);
  if (lengthFunc != null) f.lengthFunc = lengthFunc;
  f.vectorConfig = vectorConfig;
  const [xs, ys] = fieldRanges(xRange, yRange);
  for (const x of xs) for (const y of ys) f.add(f.getVector([x, y]));
  return f.setOpacity(opacity);
}

/** The step of a field range (default 0.5). */
function step(r: FieldRange | undefined | null): number {
  return r?.[2] ?? 0.5;
}

/** The options of StreamLines (Manim's keyword arguments). */
export interface StreamLinesOptions extends VectorFieldOptions {
  xRange?: FieldRange | null | undefined;
  yRange?: FieldRange | null | undefined;
  /** How far each start point moves at random (default half the y step). */
  noiseFactor?: number | null | undefined;
  nRepeats?: number | null | undefined;
  dt?: number | null | undefined;
  /** The time that each agent moves; longer gives longer lines. */
  virtualTime?: number | null | undefined;
  maxAnchorsPerLine?: number | null | undefined;
  /** How far an agent can leave the area before it stops. */
  padding?: number | null | undefined;
  strokeWidth?: number | null | undefined;
  opacity?: number | null | undefined;
}

/** One stream line and its state. */
interface Line {
  mob: Mobject;
  /** The full path. */
  points: Point[];
  /** The time of the agent (Manim `duration`). */
  duration: number;
  /** The time of its flow (Manim `time`). */
  time: number;
}

/** The flow of `startAnimation`. */
interface Flow {
  updater: (m: Mobject, dt: number) => void;
  flowSpeed: number;
  timeWidth: number;
  rateFunc: RateFunc;
}

/** The part of a passing flash at `alpha` (Manim `ShowPassingFlash`). */
function flash(alpha: number, timeWidth: number): [number, number] {
  const upper = alpha * (1 + timeWidth);
  return [Math.max(upper - timeWidth, 0), Math.min(upper, 1)];
}

/** The traces of agents in a field: Manim's `StreamLines`. Its submobjects are the lines. */
export class StreamLinesMobject extends VectorFieldMobject {
  virtualTime = 3;
  #lines: Line[] = [];
  #flow: Flow | undefined | null;
  #random = seeded(0);

  /** The lines (Manim `stream_lines`). */
  get streamLines(): Mobject[] {
    return this.#lines.map((l) => l.mob);
  }
  /** The speed of the flow of `startAnimation` (Manim `flow_speed`). */
  get flowSpeed(): number | undefined | null {
    return this.#flow?.flowSpeed;
  }
  override copy(): StreamLinesMobject {
    const c = this.copyField(new StreamLinesMobject(raw(this).copy(), this.func, {}));
    c.virtualTime = this.virtualTime;
    c.#lines = c.submobjects.map((mob, i) => {
      const own = this.#lines[i];
      return { mob, points: mob.getPoints(), duration: own?.duration ?? 0, time: 0 };
    });
    return c;
  }
  /** Adds a line, for the constructor. */
  addLine(mob: Mobject, duration: number): void {
    this.#lines.push({ mob, points: mob.getPoints(), duration, time: 0 });
    this.add(mob);
  }
  /** Each line is drawn, in random order (Manim `create`). `runTime` is the time of each line
   * (default `virtualTime`, or a function of it); `lagRatio` makes the whole 1.5 times as long. */
  create(
    lagRatio?: number | null | undefined,
    runTime?: number | ((virtualTime: number) => number) | null | undefined,
    opts: AnimationOptions = {},
  ): Animation {
    const time =
      runTime == null ? this.virtualTime : typeof runTime === "function" ? runTime(this.virtualTime) : runTime;
    const lag = lagRatio ?? time / 2 / Math.max(1, this.submobjects.length);
    const order = this.#lines.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(this.#random() * (i + 1));
      [order[i], order[j]] = [order[j] ?? j, order[i] ?? i];
    }
    const animations = order.map((i) => Create(this.#lines[i]?.mob ?? this, { ...opts, runTime: time }));
    return AnimationGroup(...animations, { lagRatio: lag });
  }
  /** Makes the lines flow on every frame, with a passing flash of `timeWidth` along each line
   * (Manim `start_animation`). With `warmUp` the lines start one by one. */
  startAnimation(
    opts: {
      warmUp?: boolean | null | undefined;
      flowSpeed?: number | null | undefined;
      timeWidth?: number | null | undefined;
      rateFunc?: RateFunc | null | undefined;
    } = {},
  ): this {
    const {
      warmUp: warmUpValue = true,
      flowSpeed: flowSpeedValue = 1,
      timeWidth: timeWidthValue = 0.3,
      rateFunc: rateFuncValue = linear,
    } = opts;
    const warmUp = warmUpValue ?? true;
    const flowSpeed = flowSpeedValue ?? 1;
    const timeWidth = timeWidthValue ?? 0.3;
    const rateFunc = rateFuncValue ?? linear;
    if (this.#flow != null) this.removeUpdater(this.#flow.updater);
    for (const line of this.#lines) {
      line.time = this.#random() * this.virtualTime * (warmUp ? -1 : 1);
    }
    const show = (line: Line, time: number): void => {
      const runTime = line.duration / flowSpeed;
      const alpha = rateFunc(Math.min(Math.max(time / runTime, 0), 1));
      const [lo, hi] = flash(alpha, timeWidth);
      line.mob.setPoints(partialPoints(line.points, lo, hi));
    };
    const updater = (_m: Mobject, dt: number): void => {
      for (const line of this.#lines) {
        line.time += dt * flowSpeed;
        if (line.time >= this.virtualTime) line.time -= this.virtualTime;
        show(line, line.time);
      }
    };
    for (const line of this.#lines) show(line, line.time);
    this.#flow = { updater, flowSpeed, timeWidth, rateFunc };
    return this.addUpdater(updater);
  }
  /** Ends the flow smoothly: each line finishes its flash, then is drawn whole (Manim
   * `end_animation`). Call `startAnimation` first. */
  endAnimation(): Animation {
    const flow = this.#flow;
    if (flow == null) {
      return wrong("endAnimation", "the stream lines do not flow", "call startAnimation() first");
    }
    this.removeUpdater(flow.updater);
    this.#flow = undefined;
    const maxRunTime = this.virtualTime / flow.flowSpeed;
    const creationRunTime = (maxRunTime / (1 + flow.timeWidth)) * easeOutSine(0.001) * 1000;
    const animations = this.#lines.map((line) => {
      const draw = UpdateFromAlphaFunc(
        line.mob,
        (mob, alpha) => {
          mob.setPoints(partialPoints(line.points, 0, alpha)).setStroke({ opacity: 1 });
        },
        { runTime: creationRunTime, rateFunc: easeOutSine },
      );
      const t0 = line.time;
      const first =
        t0 <= 0
          ? UpdateFromAlphaFunc(
              line.mob,
              (mob, alpha) => {
                if (alpha === 0) mob.setStroke({ opacity: 0 });
              },
              { runTime: Math.max(-t0 / flow.flowSpeed, 1e-3), rateFunc: linear },
            )
          : UpdateFromAlphaFunc(
              line.mob,
              (mob, alpha) => {
                const time = t0 + alpha * (this.virtualTime - t0);
                const flashAlpha = flow.rateFunc(Math.min(time / (line.duration / flow.flowSpeed), 1));
                const [lo, hi] = flash(flashAlpha, flow.timeWidth);
                mob.setPoints(partialPoints(line.points, lo, hi));
              },
              { runTime: Math.max(maxRunTime - t0 / flow.flowSpeed, 1e-3), rateFunc: linear },
            );
      return Succession(first, draw);
    });
    return AnimationGroup(...animations);
  }
}

/** Stream lines of `func` (Manim `StreamLines`): each agent starts near a grid point and moves
 * with the field for `virtualTime`. */
export function StreamLines(func: VectorFunction, opts: StreamLinesOptions = {}): StreamLinesMobject {
  const {
    xRange,
    yRange,
    noiseFactor,
    nRepeats: nRepeatsValue = 1,
    dt: dtValue = 0.05,
    virtualTime: virtualTimeValue = 3,
    maxAnchorsPerLine: maxAnchorsPerLineValue = 100,
    padding: paddingValue = 3,
    strokeWidth: strokeWidthValue = 1,
    opacity: opacityValue = 1,
    ...field
  } = opts;
  const nRepeats = nRepeatsValue ?? 1;
  const dt = dtValue ?? 0.05;
  const virtualTime = virtualTimeValue ?? 3;
  const maxAnchorsPerLine = maxAnchorsPerLineValue ?? 100;
  const padding = paddingValue ?? 3;
  const strokeWidth = strokeWidthValue ?? 1;
  const opacity = opacityValue ?? 1;
  const s = new StreamLinesMobject(engine.vGroup([]), func, field);
  s.virtualTime = virtualTime;
  const [xs, ys] = fieldRanges(xRange, yRange);
  const noise = noiseFactor ?? step(yRange) / 2;
  const random = seeded(0);
  const [xMin, xMax] = [xs[0] ?? 0, (xs.at(-1) ?? 0) + step(xRange)];
  const [yMin, yMax] = [ys[0] ?? 0, (ys.at(-1) ?? 0) + step(yRange)];
  const outside = (p: Point): boolean =>
    p[0] < xMin - padding ||
    p[0] > xMax + padding - step(xRange) ||
    p[1] < yMin - padding ||
    p[1] > yMax + padding - step(yRange);
  const maxSteps = Math.ceil(virtualTime / dt) + 1;
  for (let n = 0; n < nRepeats; n++) {
    for (const x of xs) {
      for (const y of ys) {
        const start: Point = [x - noise / 2 + noise * random(), y - noise / 2 + noise * random()];
        const points = [start];
        let steps = maxSteps;
        for (let k = 0; k < maxSteps; k++) {
          const last = points.at(-1) ?? start;
          const next = add(last, mul(func(last), dt));
          if (outside(next)) {
            steps = k;
            break;
          }
          points.push(next);
        }
        if (steps === 0) continue;
        const every = Math.max(1, Math.floor(points.length / maxAnchorsPerLine));
        const anchors = points.filter((_, i) => i % every === 0);
        if (anchors.length < 2) continue;
        const line = polyline(anchors).setPointsSmoothly(anchors);
        const middle = anchors[Math.floor(anchors.length / 2)] ?? start;
        line.setStroke(s.posToColor(middle), { width: strokeWidth, opacity });
        s.addLine(line, steps * dt);
      }
    }
  }
  return s;
}
