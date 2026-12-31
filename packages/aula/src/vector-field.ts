// Manim CE's vector fields: VectorField, ArrowVectorField and StreamLines. A vector field is a
// function from a point to a vector. StreamLines traces agents that move with the field, and
// its flow animation runs on an updater, as in Manim.
import { engine, register, SeededRandom } from "./run-engine.ts";
import { type Animation, type AnimationOptions, Mobject, polyline, add, mul, norm, raw, YELLOW } from "./engine.ts";
import { type Color, type Point, type MobjectHandle } from "aula-engine";
import { AnimationGroup, Create } from "./animations.ts";
import { BLUE_E, GREEN, RED } from "./generated/colors-palette.ts";
import { type ParsableManimColor, colorToRgb, rgbToColor } from "./colors.ts";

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
  constructor(handle: MobjectHandle, func: VectorFunction, opts: VectorFieldOptions) {
    super(handle);
    const {
      color,
      colorScheme: colorSchemeValue,
      minColorSchemeValue: minColorSchemeValueValue,
      maxColorSchemeValue: maxColorSchemeValueValue,
      colors: colorsValue,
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
    return engine().vectorFieldColor(finite(scheme(this.#c.func(pos))), min, max, colors);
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
    const count = engine().count("VectorField.nudge", "substeps", substeps, 1);
    const h = dt / count;
    const rk = (p: Point): Point => {
      const k1 = f(p);
      const k2 = f(add(p, mul(k1, h / 2)));
      const k3 = f(add(p, mul(k2, h / 2)));
      const k4 = f(add(p, mul(k3, h)));
      return mul(add(add(k1, mul(k2, 2)), add(mul(k3, 2), k4)), h / 6);
    };
    for (let i = 0; i < count; i++) {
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
  /** A function from values to `[r, g, b, a]` colours of the gradient of `colors` from `start`
   * to `end` (Manim `get_vectorized_rgba_gradient_function`). */
  getVectorizedRgbaGradientFunction(
    start: number,
    end: number,
    colors: readonly ParsableManimColor[],
  ): (values: readonly number[], opacity?: number | null | undefined) => [number, number, number, number][] {
    const list = colors.map((c) => rgbToColor(colorToRgb(c)));
    return (values, opacity) =>
      engine().vectorizedRgbaGradient(Float64Array.from(values, finite), start, end, list, opacity);
  }
}

/** A vector field with no picture (Manim `VectorField`): `VectorField(func, opts)`. */
export const VectorField = Object.assign(
  function VectorField(func: VectorFunction, opts: VectorFieldOptions = {}): VectorFieldMobject {
    return new VectorFieldMobject(engine().vGroup([]), func, opts);
  },
  {
    /** `func` moved by `shiftVector` (Manim `shift_func`). */
    shiftFunc: (func: VectorFunction, shiftVector: Point): VectorFunction => shiftFunc(func, shiftVector),
    /** `func` with its points scaled by `scalar` (Manim `scale_func`). */
    scaleFunc: (func: VectorFunction, scalar: number): VectorFunction => scaleFunc(func, scalar),
  },
);

/** `value` for the engine: an infinite value of a field takes the colour of an end of the gradient, as the largest
 * number does. */
const finite = (value: number): number =>
  value === Infinity ? Number.MAX_VALUE : value === -Infinity ? -Number.MAX_VALUE : value;

/** `[min, max]` or `[min, max, step]` of a field (the step defaults to 0.5). */
export type VectorFieldRange = readonly [number, number] | readonly [number, number, number];

/** The engine's field range of a range of the options, or undefined when left out. */
function rangeOption(
  r: VectorFieldRange | null | undefined,
): [number, number, number | null | undefined] | null | undefined {
  return r == null ? undefined : [r[0], r[1], r[2]];
}

/** Manim's field ranges: the frame by default, the step 0.5, and the end included. */
function fieldRanges(
  xRange: VectorFieldRange | undefined | null,
  yRange: VectorFieldRange | undefined | null,
): [Float64Array, Float64Array] {
  return engine().fieldRanges(rangeOption(xRange), rangeOption(yRange));
}

/** The options of ArrowVectorField (Manim's keyword arguments). */
export interface ArrowVectorFieldOptions extends VectorFieldOptions {
  xRange?: VectorFieldRange | null | undefined;
  yRange?: VectorFieldRange | null | undefined;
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
  const { xRange, yRange, lengthFunc, opacity: opacityValue, vectorConfig: vectorConfigValue, ...field } = opts;
  const opacity = opacityValue ?? 1;
  const vectorConfig = vectorConfigValue ?? {};
  const f = new ArrowVectorFieldMobject(engine().vGroup([]), func, field);
  if (lengthFunc != null) f.lengthFunc = lengthFunc;
  f.vectorConfig = vectorConfig;
  const [xs, ys] = fieldRanges(xRange, yRange);
  for (const x of xs) for (const y of ys) f.add(f.getVector([x, y]));
  return f.setOpacity(opacity);
}

/** The options of StreamLines (Manim's keyword arguments). */
export interface StreamLinesOptions extends VectorFieldOptions {
  xRange?: VectorFieldRange | null | undefined;
  yRange?: VectorFieldRange | null | undefined;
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

/** The traces of agents in a field: Manim's `StreamLines`. Its submobjects are the lines. */
export class StreamLinesMobject extends VectorFieldMobject {
  virtualTime = 3;
  #lines: Mobject[] = [];
  #random = new SeededRandom(0);

  /** The lines (Manim `stream_lines`). */
  get streamLines(): Mobject[] {
    return [...this.#lines];
  }
  override copy(): StreamLinesMobject {
    const c = this.copyField(new StreamLinesMobject(raw(this).copy(), this.func, {}));
    c.virtualTime = this.virtualTime;
    c.#lines = [...c.submobjects];
    return c;
  }
  /** Adds a line, for the constructor. */
  addLine(mob: Mobject): void {
    this.#lines.push(mob);
    this.add(mob);
  }
  /** Each line is drawn, in random order (Manim `create`). `runTime` is the time of each line
   * (default `virtualTime`, or a function of it); `lagRatio` makes the whole 1.5 times as long. */
  create(
    lagRatio?: number | null | undefined,
    runTime?: number | ((virtualTime: number) => number) | null | undefined,
    opts: Omit<AnimationOptions, "runTime"> = {},
  ): Animation {
    const time =
      runTime == null ? this.virtualTime : typeof runTime === "function" ? runTime(this.virtualTime) : runTime;
    const lag = lagRatio ?? time / 2 / Math.max(1, this.submobjects.length);
    const order = this.#random.shuffled(this.#lines.length);
    const animations = Array.from(order, (i) => Create(this.#lines[i] ?? this, { ...opts, runTime: time }));
    return AnimationGroup(...animations, { lagRatio: lag });
  }
}

/** Stream lines of `func` (Manim `StreamLines`): each agent starts near a grid point and moves
 * with the field for `virtualTime`. */
export function StreamLines(func: VectorFunction, opts: StreamLinesOptions = {}): StreamLinesMobject {
  const {
    xRange,
    yRange,
    noiseFactor,
    nRepeats: nRepeatsValue,
    dt: dtValue,
    virtualTime: virtualTimeValue,
    maxAnchorsPerLine: maxAnchorsPerLineValue,
    padding: paddingValue,
    strokeWidth: strokeWidthValue,
    opacity: opacityValue,
    ...field
  } = opts;
  const strokeWidth = strokeWidthValue ?? 1;
  const opacity = opacityValue ?? 1;
  const s = new StreamLinesMobject(engine().vGroup([]), func, field);
  const [lines, virtualTime] = engine().streamLines(
    register(func),
    rangeOption(xRange),
    rangeOption(yRange),
    noiseFactor,
    nRepeatsValue,
    dtValue,
    virtualTimeValue,
    maxAnchorsPerLineValue,
    paddingValue,
  );
  s.virtualTime = virtualTime;
  for (const line of lines) {
    const mob = polyline(line.anchors).setPointsSmoothly(line.anchors);
    mob.setStroke(s.posToColor(line.middle), { width: strokeWidth, opacity });
    s.addLine(mob);
  }
  return s;
}
