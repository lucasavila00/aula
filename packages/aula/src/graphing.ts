// Manim CE's graphing mobjects: the scales (LinearBase, LogBase), NumberLine, UnitInterval,
// CoordinateSystem, Axes, NumberPlane, PolarPlane, ComplexPlane, BarChart and SampleSpace.
// The engine draws a number line (its line, ticks, numbers and tip); the rest is built here
// from engine shapes.
import {
  type Color,
  type DecimalNumberMobject,
  type DecimalNumberOptions,
  type Point,
  type StyleOptions,
  BLACK,
  DL,
  DOWN,
  DR,
  DecimalNumber,
  FRAME_HEIGHT,
  FRAME_WIDTH,
  LEFT,
  MED_SMALL_BUFF,
  MathTex,
  Mobject,
  ORIGIN,
  PI,
  Polyline,
  RIGHT,
  SMALL_BUFF,
  TAU,
  Tex,
  UP,
  UR,
  VGroup,
  WHITE,
  add,
  gradientColors,
  lerp,
  mul,
  raw,
  sub,
  wrap,
  wrong,
  styled,
  YELLOW,
  PURE_YELLOW,
} from "./engine.ts";
import { BLUE, BLUE_D, BLUE_E, GREEN, GREEN_E, MAROON_B, DARK_GREY, LIGHT_GREY } from "./colors-palette.ts";
import { Brace, type LabelConstructor } from "./braces.ts";
import { Arrow, Circle, DashedLine, Dot, Line, Polygon, Rectangle, Triangle, type TipShape } from "./geometry.ts";
import { type ParsableManimColor, invertColor, interpolateColor } from "./colors.ts";
import { getSmoothCubicBezierHandlePoints } from "./utils.ts";
import { insertCurves } from "./curves.ts";
import { engine } from "./generated/aula.js";
import type { Mobject as RawMobject } from "./generated/interfaces/aula-engine-engine.js";
import { VDict, type VDictMobject } from "./mobjects.ts";

// --- scales ------------------------------------------------------------------------------

/** The scale of a NumberLine (Manim `_ScaleBase`): the value of a position on the line and
 * back. */
export interface Scale {
  /** The value at a linear position (Manim `function`). */
  function(value: number): number;
  /** The linear position of a value (Manim `inverse_function`). */
  inverseFunction(value: number): number;
  /** True when the axis labels come from `getCustomLabels`. */
  readonly customLabels: boolean;
  getCustomLabels?(valRange: readonly number[], unitDecimalPlaces?: number): Mobject[];
}

/** A linear scale (Manim `LinearBase`): the value is `scaleFactor` times the position. */
export class LinearBaseScale implements Scale {
  readonly scaleFactor: number;
  readonly customLabels = false;

  constructor(scaleFactor: number) {
    this.scaleFactor = scaleFactor;
  }
  function(value: number): number {
    return this.scaleFactor * value;
  }
  inverseFunction(value: number): number {
    return value / this.scaleFactor;
  }
}

/** Manim's `LinearBase(scaleFactor)`. */
export function LinearBase(scaleFactor = 1): LinearBaseScale {
  return new LinearBaseScale(scaleFactor);
}

/** A logarithmic scale (Manim `LogBase`): the value is `base` to the power of the position. */
export class LogBaseScale implements Scale {
  readonly base: number;
  readonly customLabels: boolean;

  constructor(base: number, customLabels: boolean) {
    this.base = base;
    this.customLabels = customLabels;
  }
  function(value: number): number {
    return this.base ** value;
  }
  inverseFunction(value: number): number {
    if (value <= 0) wrong("LogBase", "log(0) is undefined", "give values greater than 0");
    return Math.log(value) / Math.log(this.base);
  }
  /** A `base^{exponent}` label for each value (Manim `get_custom_labels`). */
  getCustomLabels(
    valRange: readonly number[],
    unitDecimalPlaces = 0,
    baseConfig: { fontSize?: number } = {},
  ): Mobject[] {
    return valRange.map((v) =>
      MathTex(`${String(this.base)}^{${this.inverseFunction(v).toFixed(unitDecimalPlaces)}}`, baseConfig),
    );
  }
}

/** Manim's `LogBase(base, customLabels)`. */
export function LogBase(base = 10, customLabels = true): LogBaseScale {
  return new LogBaseScale(base, customLabels);
}

// --- NumberLine ----------------------------------------------------------------------------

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
  /** Makes the labels of `addLabels` and of the axis labels. */
  labelConstructor?: LabelConstructor;
  /** The scale of the values (Manim `scaling`): `m.LinearBase()` (the default) or `m.LogBase()`. */
  scaling?: Scale;
  /** The shape of the tip, such as `m.StealthTip` (default: a filled triangle). */
  tipShape?: TipShape;
  lineToNumberBuff?: number;
  /** Manim's `decimal_number_config`: the options of the numbers. */
  decimalNumberConfig?: DecimalNumberOptions;
  numbersToExclude?: readonly number[];
  /** Numbers at these values instead of at the ticks. */
  numbersToInclude?: readonly number[];
}

/** Manim's `_decimal_places_from_step`: the digits after the point of the step. */
function placesOf(step: number): number {
  const s = String(step);
  return s.includes(".") ? (s.split(".")[1]?.length ?? 0) : 0;
}

/** NumPy's `arange(start, stop, step)`. */
function arange(start: number, stop: number, step: number): number[] {
  const n = step > 0 ? Math.ceil((stop - start) / step) : step < 0 ? Math.ceil((start - stop) / -step) : 0;
  return Array.from({ length: Math.max(0, n) }, (_, i) => start + i * step);
}

/** The settings that a NumberLine keeps for its methods. */
interface LineSettings {
  xRange: readonly [number, number, number];
  tickSize: number;
  longerTickMultiple: number;
  numbersWithElongatedTicks: readonly number[];
  includeTip: boolean;
  excludeOriginTick: boolean;
  labelDirection: Point;
  lineToNumberBuff: number;
  fontSize: number;
  numberConfig: DecimalNumberOptions;
  numbersToExclude: readonly number[];
  numbersToInclude: readonly number[] | undefined;
  scaling: Scale;
  labelConstructor: LabelConstructor;
}

const defaultLabel: LabelConstructor = (t) => MathTex(t);

/** A number line: Manim's `NumberLine`. Its own path is the line; its submobjects are the
 * ticks, the numbers, the tip (with `includeTip`) and the labels of `addLabels`. */
export class NumberLineMobject extends Mobject {
  readonly #s: LineSettings;
  #labels: Mobject | undefined;

  constructor(handle: RawMobject, settings: LineSettings) {
    super(handle);
    this.#s = settings;
  }
  override copy(): NumberLineMobject {
    const c = new NumberLineMobject(raw(this).copy(), this.#s);
    if (this.#labels !== undefined) c.#labels = c.submobjects.at(-1);
    return c;
  }
  /** `[min, max, step]` (Manim `x_range`). */
  get xRange(): readonly [number, number, number] {
    return this.#s.xRange;
  }
  get scaling(): Scale {
    return this.#s.scaling;
  }
  override get fontSize(): number {
    return this.#s.fontSize;
  }
  get labelConstructor(): LabelConstructor {
    return this.#s.labelConstructor;
  }
  get labelDirection(): Point {
    return this.#s.labelDirection;
  }
  get lineToNumberBuff(): number {
    return this.#s.lineToNumberBuff;
  }
  /** The point of `number` on the line (Manim `number_to_point`). */
  numberToPoint(number: number): Point {
    const [min, max] = this.#s.xRange;
    return lerp(this.getStart(), this.getEnd(), (this.#s.scaling.inverseFunction(number) - min) / (max - min));
  }
  n2p(number: number): Point {
    return this.numberToPoint(number);
  }
  /** The number at `point`, projected on the line (Manim `point_to_number`). */
  pointToNumber(point: Point): number {
    const [min, max] = this.#s.xRange;
    const start = this.getStart();
    const v = sub(this.getEnd(), start);
    const d = sub(point, start);
    const proportion = (d[0] * v[0] + d[1] * v[1]) / (v[0] * v[0] + v[1] * v[1]);
    return this.#s.scaling.function(min + proportion * (max - min));
  }
  p2n(point: Point): number {
    return this.pointToNumber(point);
  }
  /** Frame units for one unit of the line. */
  getUnitSize(): number {
    return this.getLength() / (this.#s.xRange[1] - this.#s.xRange[0]);
  }
  /** Rotates the line by `angle` about the point of 0 (Manim `rotate_about_zero`). */
  rotateAboutZero(angle: number): this {
    return this.rotateAboutNumber(0, angle);
  }
  /** Rotates the line by `angle` about the point of `number` (Manim `rotate_about_number`). */
  rotateAboutNumber(number: number, angle: number): this {
    return this.rotate(angle, { aboutPoint: this.n2p(number) });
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
    return this.#s.includeTip ? this.submobjects[2] : undefined;
  }
  /** The labels of `addLabels`, or undefined. */
  get labels(): Mobject | undefined {
    return this.#labels;
  }
  #child(i: number): Mobject {
    return this.submobjects[i] ?? wrong("NumberLine", "the number line has lost its parts");
  }
  /** The values of the ticks (Manim `get_tick_range`), through the scale. */
  getTickRange(): number[] {
    const [xMin, x, step] = this.#s.xRange;
    const xMax = this.#s.includeTip ? x : x + 1e-6;
    let range: number[];
    if ((xMin < xMax && xMax < 0) || (xMax > xMin && xMin > 0)) range = arange(xMin, xMax, step);
    else {
      const start = this.#s.excludeOriginTick ? step : 0;
      const low = arange(start, Math.abs(xMin) + 1e-6, step).map((v) => -v);
      const high = arange(start, xMax, step);
      range = [...new Set([...low, ...high].map((v) => (Object.is(v, -0) ? 0 : v)))].toSorted((a, b) => a - b);
    }
    return range.map((v) => this.#s.scaling.function(v));
  }
  /** A tick at `x`, `size` above and below the line (Manim `get_tick`). */
  getTick(x: number, size: number = this.#s.tickSize): Mobject {
    const tick = Line(mul(DOWN, size), mul(UP, size));
    tick.rotate(this.getAngle()).moveTo(this.numberToPoint(x));
    return tick.setStroke(this.getStrokeColor(), { width: this.getStrokeWidth(), opacity: this.getStrokeOpacity() });
  }
  /** Draws the ticks again (Manim `add_ticks`). */
  addTicks(): this {
    const ticks = this.ticks;
    ticks.remove(...ticks.submobjects);
    const long = this.#s.numbersWithElongatedTicks.map((n) => n - this.#s.xRange[0]);
    for (const x of this.getTickRange()) {
      const elongated = long.some((o) => Math.abs(x - this.#s.xRange[0] - o) < 1e-8);
      ticks.add(this.getTick(x, elongated ? this.#s.tickSize * this.#s.longerTickMultiple : this.#s.tickSize));
    }
    return this;
  }
  getTickMarks(): Mobject {
    return this.ticks;
  }
  /** A DecimalNumber of `x`, next to its point (Manim `get_number_mobject`). */
  getNumberMobject(
    x: number,
    opts: DecimalNumberOptions & { direction?: Point; buff?: number; labelConstructor?: LabelConstructor } = {},
  ): DecimalNumberMobject {
    const {
      direction = this.#s.labelDirection,
      buff = this.#s.lineToNumberBuff,
      labelConstructor: _,
      ...config
    } = opts;
    const number = DecimalNumber(x, { fontSize: this.#s.fontSize, ...this.#s.numberConfig, ...config });
    number.nextTo(this.numberToPoint(x), direction, { buff });
    if (x < 0 && this.#s.labelDirection[0] === 0) number.shift(mul(LEFT, (number.submobjects[0]?.width ?? 0) / 2));
    return number;
  }
  /** A number at each value, or at each tick by default (Manim `get_number_mobjects`). */
  getNumberMobjects(...numbers: (number | (DecimalNumberOptions & { direction?: Point; buff?: number }))[]): Mobject {
    const values = numbers.filter((n): n is number => typeof n === "number");
    const opts = numbers.find((n) => typeof n === "object") ?? {};
    const shown = values.length > 0 ? values : this.#defaultNumbers();
    return VGroup(shown.map((n) => this.getNumberMobject(n, opts)));
  }
  #defaultNumbers(): number[] {
    return (this.#s.numbersToInclude ?? this.getTickRange()).filter((x) => !this.#s.numbersToExclude.includes(x));
  }
  /** The numbers at the ticks (Manim `get_labels`). */
  getLabels(): Mobject {
    return this.getNumberMobjects();
  }
  /** Draws a number at each value, or at each tick by default (Manim `add_numbers`). */
  addNumbers(
    xValues?: readonly number[],
    opts: DecimalNumberOptions & { excluding?: readonly number[]; labelConstructor?: LabelConstructor } = {},
  ): this {
    const { excluding = this.#s.numbersToExclude, ...rest } = opts;
    const numbers = this.numbers;
    numbers.remove(...numbers.submobjects);
    for (const x of xValues ?? this.getTickRange()) {
      if (!excluding.includes(x)) numbers.add(this.getNumberMobject(x, rest));
    }
    return this;
  }
  /** Puts a label at each value (Manim `add_labels`): a string with the default MathTex is a
   * `Tex`, as in Manim. */
  addLabels(
    dictValues: Readonly<Record<number, string | number | Mobject>> | ReadonlyMap<number, string | number | Mobject>,
    opts: { direction?: Point; buff?: number; fontSize?: number; labelConstructor?: LabelConstructor } = {},
  ): this {
    const {
      direction = this.#s.labelDirection,
      buff = this.#s.lineToNumberBuff,
      fontSize = this.#s.fontSize,
      labelConstructor = this.#s.labelConstructor,
    } = opts;
    const entries =
      dictValues instanceof Map ? [...dictValues] : Object.entries(dictValues).map(([k, v]) => [Number(k), v] as const);
    const labels = VGroup();
    for (const [x, value] of entries) {
      const label =
        value instanceof Mobject
          ? value
          : typeof value === "string" && labelConstructor === defaultLabel
            ? Tex(value)
            : labelConstructor(String(value), { fontSize });
      if (label.fontSize > 0) label.scale(fontSize / label.fontSize);
      labels.add(label.nextTo(this.numberToPoint(x), direction, { buff }));
    }
    if (this.#labels !== undefined) this.remove(this.#labels);
    this.#labels = labels;
    this.add(labels);
    return this;
  }
  /** A label of text, a number or a mobject, made with the label constructor. */
  createLabelTex(label: string | number | Mobject): Mobject {
    return label instanceof Mobject ? label : this.#s.labelConstructor(String(label), {});
  }
}

/** A number line as a type: what NumberLine returns. */
export type NumberLine = NumberLineMobject;

/** A number line (Manim `NumberLine`): `NumberLine({ xRange: [0, 10, 2], length: 8, includeNumbers: true })`. */
export function NumberLine(opts: NumberLineOptions = {}): NumberLineMobject {
  const xRange = fullRange(opts.xRange ?? [-7, 7, 1]);
  const scaling = opts.scaling ?? LinearBase();
  const numberConfig = opts.decimalNumberConfig ?? {};
  const places = numberConfig.numDecimalPlaces ?? placesOf(xRange[2]);
  if (!Number.isSafeInteger(places) || places < 0 || places > 100) {
    wrong(
      "NumberLine",
      `decimalNumberConfig.numDecimalPlaces must be a whole number from 0 to 100; got ${String(places)}`,
    );
  }
  const plain = scaling instanceof LinearBaseScale && scaling.scaleFactor === 1;
  const includeNumbers = opts.includeNumbers ?? false;
  const settings: LineSettings = {
    xRange,
    tickSize: opts.tickSize ?? 0.1,
    longerTickMultiple: opts.longerTickMultiple ?? 2,
    numbersWithElongatedTicks: opts.numbersWithElongatedTicks ?? [],
    includeTip: opts.includeTip ?? false,
    excludeOriginTick: opts.excludeOriginTick ?? false,
    labelDirection: opts.labelDirection ?? DOWN,
    lineToNumberBuff: opts.lineToNumberBuff ?? MED_SMALL_BUFF,
    fontSize: opts.fontSize ?? 36,
    numberConfig: { ...numberConfig, numDecimalPlaces: places },
    numbersToExclude: opts.numbersToExclude ?? [],
    numbersToInclude: opts.numbersToInclude,
    scaling,
    labelConstructor: opts.labelConstructor ?? defaultLabel,
  };
  const handle = engine.numberLine({
    xRange,
    ...(opts.length === undefined ? {} : { length: opts.length }),
    unitSize: opts.unitSize ?? 1,
    includeTicks: opts.includeTicks ?? true,
    tickSize: settings.tickSize,
    numbersWithElongatedTicks: Float64Array.from(settings.numbersWithElongatedTicks),
    longerTickMultiple: settings.longerTickMultiple,
    excludeOriginTick: settings.excludeOriginTick,
    rotation: opts.rotation ?? 0,
    strokeWidth: opts.strokeWidth ?? 2,
    color: opts.color ?? WHITE,
    includeTip: settings.includeTip,
    tipWidth: opts.tipWidth ?? 0.35,
    tipHeight: opts.tipHeight ?? 0.35,
    includeNumbers: includeNumbers && plain,
    fontSize: settings.fontSize,
    labelDirection: settings.labelDirection,
    lineToNumberBuff: settings.lineToNumberBuff,
    numDecimalPlaces: places,
    numbersToExclude: Float64Array.from(settings.numbersToExclude),
    ...(opts.numbersToInclude === undefined ? {} : { numbersToInclude: Float64Array.from(opts.numbersToInclude) }),
  });
  const line = new NumberLineMobject(handle, settings);
  if (opts.tipShape !== undefined && settings.includeTip) {
    const old = line.tip;
    if (old !== undefined) line.remove(old);
    const tip = opts.tipShape({ length: opts.tipHeight ?? 0.35, width: opts.tipWidth ?? 0.35 });
    tip.setColor(opts.color ?? WHITE);
    tip.rotate(line.getAngle() - tip.tipAngle);
    line.add(tip.shift(sub(line.getEnd(), tip.tipPoint)));
  }
  if (includeNumbers && !plain) {
    if (scaling.customLabels && scaling.getCustomLabels !== undefined) {
      const ticks = line.getTickRange();
      const labels = scaling.getCustomLabels(ticks, places);
      line.addLabels(new Map(ticks.map((t, i) => [t, labels[i] ?? String(t)])));
    } else line.addNumbers(opts.numbersToInclude);
  }
  return line;
}

/** The interval from 0 to 1 (Manim `UnitInterval`): ticks every 0.1, 10 units long. */
export function UnitInterval(opts: NumberLineOptions = {}): NumberLineMobject {
  const {
    unitSize = 10,
    numbersWithElongatedTicks = [0, 1],
    decimalNumberConfig = { numDecimalPlaces: 1 },
    ...rest
  } = opts;
  return NumberLine({ xRange: [0, 1, 0.1], unitSize, numbersWithElongatedTicks, decimalNumberConfig, ...rest });
}

// --- coordinate systems ----------------------------------------------------------------------

/** Manim's `_origin_shift`: the number of an axis that is at the origin of the axes. */
function originShift(r: readonly [number, number, number]): number {
  return r[0] > 0 ? r[0] : r[1] < 0 ? r[1] : 0;
}

/** Manim's `shift_onto_screen`: moves an edge that is out of the frame onto it. */
function shiftOntoScreen(mobject: Mobject, buff: number): void {
  for (const v of [UP, DOWN, LEFT, RIGHT]) {
    const half = (v[0] === 0 ? FRAME_HEIGHT : FRAME_WIDTH) / 2;
    const edge = mobject.getCriticalPoint(v);
    if (edge[0] * v[0] + edge[1] * v[1] > half - buff) mobject.toEdge(v, { buff });
  }
}

/** A function of x that `plot` drew (Manim `ParametricFunction` with `underlying_function`). */
export class PlotMobject extends Mobject {
  /** The function (Manim `underlying_function`). */
  readonly underlyingFunction: (x: number) => number;
  /** The point of the curve at `t` (Manim `function`). */
  readonly function: (t: number) => Point;
  readonly tMin: number;
  readonly tMax: number;

  constructor(
    handle: RawMobject,
    f: (x: number) => number,
    point: (t: number) => Point,
    range: readonly [number, number],
  ) {
    super(handle);
    this.underlyingFunction = f;
    this.function = point;
    this.tMin = range[0];
    this.tMax = range[1];
  }
  override copy(): PlotMobject {
    return new PlotMobject(raw(this).copy(), this.underlyingFunction, this.function, [this.tMin, this.tMax]);
  }
}

/** A smooth curve through `point(t)` at `t` from `range[0]` to `range[1]` every `range[2]`. */
function curveThrough(point: (t: number) => Point, range: readonly [number, number, number]): Mobject {
  const ts = [...arange(range[0], range[1], range[2]), range[1]];
  const samples = ts.map(point).filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (samples.length < 2) return wrong("plot", "the function has fewer than two finite points in the range");
  return Polyline(samples).setPointsSmoothly(samples);
}

/** The options of CoordinateSystem (Manim's keyword arguments). */
export interface CoordinateSystemOptions {
  xRange?: Range;
  yRange?: Range;
  xLength?: number | undefined;
  yLength?: number | undefined;
}

/** The common part of Axes and the planes: Manim's `CoordinateSystem`. */
export abstract class CoordinateSystem extends Mobject {
  readonly xRange: readonly [number, number, number];
  readonly yRange: readonly [number, number, number];
  readonly xLength: number | undefined;
  readonly yLength: number | undefined;
  /** The labels of `addCoordinates` (Manim `coordinate_labels`). */
  coordinateLabels: Mobject | undefined;

  constructor(handle: RawMobject, opts: CoordinateSystemOptions) {
    super(handle);
    this.xRange = fullRange(opts.xRange ?? [-7, 7, 1]);
    this.yRange = fullRange(opts.yRange ?? [-4, 4, 1]);
    this.xLength = opts.xLength;
    this.yLength = opts.yLength;
  }
  abstract coordsToPoint(x: number, y: number): Point;
  abstract pointToCoords(point: Point): [number, number];
  /** The axes as a VGroup. */
  abstract getAxes(): Mobject;
  /** The point of the polar coordinates (Manim `polar_to_point`). */
  polarToPoint(radius: number, azimuth: number): Point {
    return this.coordsToPoint(radius * Math.cos(azimuth), radius * Math.sin(azimuth));
  }
  /** The polar coordinates `[radius, azimuth]` of `point` (Manim `point_to_polar`). */
  pointToPolar(point: Point): [number, number] {
    const [x, y] = this.pointToCoords(point);
    return [Math.hypot(x, y), Math.atan2(y, x)];
  }
  c2p(x: number, y: number): Point {
    return this.coordsToPoint(x, y);
  }
  p2c(point: Point): [number, number] {
    return this.pointToCoords(point);
  }
  pr2pt(radius: number, azimuth: number): Point {
    return this.polarToPoint(radius, azimuth);
  }
  pt2pr(point: Point): [number, number] {
    return this.pointToPolar(point);
  }
  /** Axis `index`: 0 is x, 1 is y. */
  getAxis(index: number): NumberLineMobject {
    const axis = this.getAxes().submobjects[index];
    return axis instanceof NumberLineMobject ? axis : wrong("getAxis", `there is no axis ${String(index)}`);
  }
  /** The point of the coordinates (0, 0). */
  getOrigin(): Point {
    return this.coordsToPoint(0, 0);
  }
  getXAxis(): NumberLineMobject {
    return this.getAxis(0);
  }
  getYAxis(): NumberLineMobject {
    return this.getAxis(1);
  }
  getXUnitSize(): number {
    return this.getXAxis().getUnitSize();
  }
  getYUnitSize(): number {
    return this.getYAxis().getUnitSize();
  }
  #axisLabel(
    label: string | number | Mobject,
    axis: NumberLineMobject,
    edge: Point,
    direction: Point,
    buff: number,
  ): Mobject {
    const mobject = this.getXAxis().createLabelTex(label);
    mobject.nextTo(axis.getEdgeCenter(edge), direction, { buff });
    shiftOntoScreen(mobject, MED_SMALL_BUFF);
    return mobject;
  }
  /** A label at the right end of the x axis (Manim `get_x_axis_label`): a string is a `MathTex`. */
  getXAxisLabel(
    label: string | number | Mobject,
    opts: { edge?: Point; direction?: Point; buff?: number } = {},
  ): Mobject {
    return this.#axisLabel(label, this.getXAxis(), opts.edge ?? UR, opts.direction ?? UR, opts.buff ?? SMALL_BUFF);
  }
  /** A label at the top of the y axis (Manim `get_y_axis_label`). */
  getYAxisLabel(
    label: string | number | Mobject,
    opts: { edge?: Point; direction?: Point; buff?: number } = {},
  ): Mobject {
    return this.#axisLabel(
      label,
      this.getYAxis(),
      opts.edge ?? UR,
      opts.direction ?? [1, 0.5],
      opts.buff ?? SMALL_BUFF,
    );
  }
  /** Both labels, as a VGroup (Manim `get_axis_labels`). */
  getAxisLabels(xLabel: string | number | Mobject = "x", yLabel: string | number | Mobject = "y"): Mobject {
    return VGroup(this.getXAxisLabel(xLabel), this.getYAxisLabel(yLabel));
  }
  /** Numbers or labels on each axis (Manim `add_coordinates`): for each axis, a list of values,
   * an object of value to label, or undefined for the ticks. */
  addCoordinates(
    ...axesNumbers: (readonly number[] | Readonly<Record<number, string | number | Mobject>> | undefined)[]
  ): this {
    const labels = VGroup();
    const axes = this.getAxes().submobjects.filter((a): a is NumberLineMobject => a instanceof NumberLineMobject);
    axes.forEach((axis, i) => {
      const values = axesNumbers[i];
      if (isLabelDict(values)) {
        axis.addLabels(values);
        if (axis.labels !== undefined) labels.add(axis.labels);
      } else if (values === undefined && axis.scaling.customLabels && axis.scaling.getCustomLabels !== undefined) {
        const ticks = axis.getTickRange();
        const custom = axis.scaling.getCustomLabels(ticks);
        axis.addLabels(new Map(ticks.map((t, k) => [t, custom[k] ?? String(t)])));
        if (axis.labels !== undefined) labels.add(axis.labels);
      } else {
        axis.addNumbers(values);
        labels.add(axis.numbers);
      }
    });
    this.coordinateLabels = labels;
    return this;
  }
  /** A line from axis `index` to `point`, a DashedLine by default (Manim
   * `get_line_from_axis_to_point`). */
  getLineFromAxisToPoint(
    index: number,
    point: Point,
    opts: {
      lineFunc?: (start: Point, end: Point, style: StyleOptions) => Mobject;
      lineConfig?: StyleOptions;
      color?: Color;
      strokeWidth?: number;
    } = {},
  ): Mobject {
    const {
      lineFunc = (a, b, style) => DashedLine(a, b, style),
      lineConfig = {},
      color = WHITE,
      strokeWidth = 2,
    } = opts;
    const axis = this.getAxis(index);
    const start = axis.getStart();
    const v = sub(axis.getEnd(), start);
    const t = ((point[0] - start[0]) * v[0] + (point[1] - start[1]) * v[1]) / (v[0] * v[0] + v[1] * v[1]);
    return lineFunc(add(start, mul(v, t)), point, { ...lineConfig, color, strokeWidth });
  }
  /** A line from the x axis up or down to `point` (Manim `get_vertical_line`). */
  getVerticalLine(point: Point, opts: Parameters<CoordinateSystem["getLineFromAxisToPoint"]>[2] = {}): Mobject {
    return this.getLineFromAxisToPoint(0, point, opts);
  }
  /** A line from the y axis across to `point` (Manim `get_horizontal_line`). */
  getHorizontalLine(point: Point, opts: Parameters<CoordinateSystem["getLineFromAxisToPoint"]>[2] = {}): Mobject {
    return this.getLineFromAxisToPoint(1, point, opts);
  }
  /** The horizontal and the vertical line to `point` (Manim `get_lines_to_point`). */
  getLinesToPoint(point: Point, opts: Parameters<CoordinateSystem["getLineFromAxisToPoint"]>[2] = {}): Mobject {
    return VGroup(this.getHorizontalLine(point, opts), this.getVerticalLine(point, opts));
  }
  /** The graph of `function` (Manim `plot`): a smooth curve through samples, 10 for each step
   * of `xRange` (or every `xRange[2]` with a step). */
  plot(
    fn: (x: number) => number,
    opts: StyleOptions & {
      xRange?: Range;
      useVectorized?: boolean;
      /** Colours along the graph by value: a list of colours spread over the range of the axis
       * `colorscaleAxis`, or a list of `[color, pivot]`. */
      colorscale?: readonly (ParsableManimColor | readonly [ParsableManimColor, number])[];
      /** The axis of `colorscale`: 0 is x, 1 is y (the default). */
      colorscaleAxis?: number;
    } = {},
  ): PlotMobject {
    const { xRange: r, useVectorized: _, colorscale, colorscaleAxis = 1, ...style } = opts;
    const t: [number, number, number] = [...this.xRange];
    if (r !== undefined) {
      t[0] = r[0];
      t[1] = r[1];
      if (r[2] !== undefined) t[2] = r[2];
    }
    if (r === undefined || r.length < 3) t[2] /= 10;
    const point = (x: number): Point => this.c2p(x, fn(x));
    const curve = styled(curveThrough(point, t), style);
    const graph = new PlotMobject(raw(curve), fn, point, [t[0], t[1]]);
    if (colorscale !== undefined && colorscale.length > 0) this.#colorscale(graph, colorscale, colorscaleAxis, t);
    return graph;
  }
  /** Manim's `colorscale` of `plot`: each curve of the graph, from one sample to the next,
   * becomes a submobject in the colour of its first sample; the graph's own stroke is hidden. */
  #colorscale(
    graph: PlotMobject,
    colorscale: readonly (ParsableManimColor | readonly [ParsableManimColor, number])[],
    axis: number,
    t: readonly [number, number, number],
  ): void {
    const pairs = colorscale.every((c) => Array.isArray(c) && c.length === 2 && typeof c[1] === "number");
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `pairs` checked the form
    const pivoted = pairs ? (colorscale as readonly (readonly [ParsableManimColor, number])[]) : undefined;
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- without pairs, each item is a colour
    const colors = pivoted?.map((p) => p[0]) ?? (colorscale as readonly ParsableManimColor[]);
    const range = axis === 0 ? this.xRange : this.yRange;
    const pivots =
      pivoted?.map((p) => p[1]) ??
      colors.map((_, i) => range[0] + ((range[1] - range[0]) * i) / Math.max(1, colors.length - 1));
    const colorAt = (v: number): Color => {
      const first = pivots[0] ?? 0;
      if (v <= first) return interpolateColor(colors[0] ?? WHITE, colors[0] ?? WHITE, 0);
      const i = pivots.findIndex((p) => p > v);
      if (i < 0) return interpolateColor(colors.at(-1) ?? WHITE, colors.at(-1) ?? WHITE, 0);
      const [p0, p1] = [pivots[i - 1] ?? first, pivots[i] ?? first];
      return interpolateColor(colors[i - 1] ?? WHITE, colors[i] ?? WHITE, Math.min((v - p0) / (p1 - p0), 1));
    };
    const xs = [...arange(t[0], t[1], t[2]), t[1]];
    const points = graph.getPoints();
    const width = graph.getStrokeWidth();
    for (let i = 0; i + 3 < points.length; i += 4) {
      const x = xs[i / 4] ?? t[1];
      const value = axis === 0 ? x : graph.underlyingFunction(x);
      const piece = Polyline(ORIGIN, ORIGIN).setPoints(points.slice(i, i + 4));
      graph.add(piece.setStroke(colorAt(value), { width }));
    }
    graph.setStroke({ opacity: 0 }).submobjects.forEach((p) => p.setStroke({ opacity: 1 }));
  }
  /** The curve where `func(x, y)` is 0 (Manim `plot_implicit_curve`), by marching squares on
   * a grid of about `maxQuads` cells. */
  plotImplicitCurve(
    func: (x: number, y: number) => number,
    opts: StyleOptions & { minDepth?: number; maxQuads?: number } = {},
  ): Mobject {
    const { minDepth = 5, maxQuads = 1500, ...style } = opts;
    const side = Math.max(2 ** Math.max(1, minDepth), Math.round(Math.sqrt(maxQuads)));
    const [x0, x1] = this.xRange;
    const [y0, y1] = this.yRange;
    const segments = marchingSquares(func, [x0, x1], [y0, y1], side);
    const parts = joinSegments(segments).map((path) => {
      const pts = path.map(([x, y]) => this.c2p(x, y));
      return Polyline(pts);
    });
    return styled(VGroup(parts), style);
  }
  /** The curve of `function(t)` = `[x, y]` in coordinates (Manim `plot_parametric_curve`). */
  plotParametricCurve(
    fn: (t: number) => readonly [number, number],
    opts: StyleOptions & { tRange?: Range; useVectorized?: boolean } = {},
  ): Mobject {
    const { tRange = [0, 1, 0.01], useVectorized: _, ...style } = opts;
    const point = (t: number): Point => {
      const [x, y] = fn(t);
      return this.c2p(x, y);
    };
    return styled(curveThrough(point, fullRange(tRange)), style);
  }
  /** The curve of `rFunc(theta)` in polar coordinates (Manim `plot_polar_graph`). */
  plotPolarGraph(rFunc: (theta: number) => number, opts: StyleOptions & { thetaRange?: Range } = {}): Mobject {
    const { thetaRange = [0, TAU, 0.01], ...style } = opts;
    const range = fullRange(thetaRange);
    if (thetaRange.length < 3) range[2] = 0.01;
    return styled(
      curveThrough((th) => this.pr2pt(rFunc(th), th), range),
      style,
    );
  }
  /** The point of `graph` at `x` (Manim `input_to_graph_point`). */
  inputToGraphPoint(x: number, graph: Mobject): Point {
    if (graph instanceof PlotMobject) return graph.function(x);
    let [lo, hi] = [0, 1];
    const xAt = (a: number): number => this.pointToCoords(graph.pointFromProportion(a))[0];
    const increasing = xAt(1) >= xAt(0);
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (xAt(mid) < x === increasing) lo = mid;
      else hi = mid;
    }
    const p = graph.pointFromProportion((lo + hi) / 2);
    if (Math.abs(this.pointToCoords(p)[0] - x) > 1e-3) {
      wrong("inputToGraphPoint", `x=${String(x)} is not in the range of the graph`);
    }
    return p;
  }
  /** `[x, f(x)]` (Manim `input_to_graph_coords`). */
  inputToGraphCoords(x: number, graph: PlotMobject): [number, number] {
    return [x, graph.underlyingFunction(x)];
  }
  i2gc(x: number, graph: PlotMobject): [number, number] {
    return this.inputToGraphCoords(x, graph);
  }
  i2gp(x: number, graph: Mobject): Point {
    return this.inputToGraphPoint(x, graph);
  }
  /** A label of `graph` (Manim `get_graph_label`): at `xVal`, or at the right end that is in
   * the frame, in the colour of the graph. */
  getGraphLabel(
    graph: Mobject,
    label: string | number | Mobject = "f(x)",
    opts: {
      xVal?: number;
      direction?: Point;
      buff?: number;
      color?: Color;
      dot?: boolean;
      dotConfig?: StyleOptions & { radius?: number };
    } = {},
  ): Mobject {
    const {
      xVal,
      direction = RIGHT,
      buff = MED_SMALL_BUFF,
      color = graph.getStrokeColor(),
      dot = false,
      dotConfig = {},
    } = opts;
    const labelMob = this.getXAxis().createLabelTex(label).setColor(color);
    let point: Point;
    if (xVal === undefined) {
      point = this.inputToGraphPoint(this.xRange[0], graph);
      for (let k = 0; k < 100; k++) {
        const x = this.xRange[1] + ((this.xRange[0] - this.xRange[1]) * k) / 99;
        const p = this.inputToGraphPoint(x, graph);
        if (p[1] < FRAME_HEIGHT / 2) {
          point = p;
          break;
        }
      }
    } else point = this.inputToGraphPoint(xVal, graph);
    labelMob.nextTo(point, direction, { buff });
    shiftOntoScreen(labelMob, MED_SMALL_BUFF);
    if (dot) labelMob.add(Dot(point, dotConfig));
    return labelMob;
  }
  /** Rectangles under `graph` from `xRange` every `dx` (Manim `get_riemann_rectangles`). */
  getRiemannRectangles(
    graph: PlotMobject,
    opts: {
      xRange?: Range;
      dx?: number;
      inputSampleType?: "left" | "right" | "center";
      strokeWidth?: number;
      strokeColor?: Color;
      fillOpacity?: number;
      color?: Color | readonly Color[];
      showSignedArea?: boolean;
      boundedGraph?: PlotMobject;
      blend?: boolean;
      widthScaleFactor?: number;
    } = {},
  ): Mobject {
    const {
      dx = 0.1,
      inputSampleType = "left",
      strokeWidth = 1,
      strokeColor = BLACK,
      fillOpacity = 1,
      color = [BLUE, GREEN],
      showSignedArea = true,
      boundedGraph,
      blend = false,
      widthScaleFactor = 1.001,
    } = opts;
    const range =
      opts.xRange ??
      (boundedGraph === undefined
        ? [graph.tMin, graph.tMax]
        : [Math.max(graph.tMin, boundedGraph.tMin), Math.min(graph.tMax, boundedGraph.tMax)]);
    const xs = arange(range[0], range[1], dx);
    const colors = gradientColors(typeof color === "string" ? [color] : color, xs.length);
    const offset = { left: 0, right: dx, center: dx / 2 }[inputSampleType];
    const rects = xs.map((x, i) => {
      const graphPoint = this.inputToGraphPoint(x + offset, graph);
      const y = boundedGraph === undefined ? originShift(this.yRange) : boundedGraph.underlyingFunction(x);
      const corners = [this.c2p(x, y), this.c2p(x + widthScaleFactor * dx, y), graphPoint];
      const [left, right] = [Math.min(...corners.map((c) => c[0])), Math.max(...corners.map((c) => c[0]))];
      const [bottom, top] = [Math.min(...corners.map((c) => c[1])), Math.max(...corners.map((c) => c[1]))];
      const rect = Rectangle({ width: Math.max(right - left, 1e-9), height: Math.max(top - bottom, 1e-9) }).moveTo([
        (left + right) / 2,
        (bottom + top) / 2,
      ]);
      let c = colors[i] ?? BLUE;
      if (this.p2c(graphPoint)[1] < y && showSignedArea) c = invertColor(c);
      rect.setFill(c, { opacity: fillOpacity }).setStroke(blend ? c : strokeColor, { width: strokeWidth });
      return rect;
    });
    return VGroup(rects);
  }
  /** The area between `graph` and the x axis, or `boundedGraph` (Manim `get_area`). A list of
   * colours fills with the first. */
  getArea(
    graph: PlotMobject,
    opts: StyleOptions & {
      xRange?: readonly [number, number];
      color?: Color | readonly Color[];
      opacity?: number;
      boundedGraph?: PlotMobject;
    } = {},
  ): Mobject {
    const { xRange, color = [BLUE, GREEN], opacity = 0.3, boundedGraph, ...style } = opts;
    let [a, b] = xRange ?? [graph.tMin, graph.tMax];
    if (boundedGraph !== undefined) {
      if (boundedGraph.tMin > b || boundedGraph.tMax < a)
        wrong("getArea", "the ranges of the two graphs do not overlap");
      a = Math.max(a, boundedGraph.tMin);
      b = Math.min(b, boundedGraph.tMax);
    }
    const inside = (g: PlotMobject): Point[] => [
      g.function(a),
      ...g.getPoints().filter((p) => {
        const x = this.p2c(p)[0];
        return a <= x && x <= b;
      }),
      g.function(b),
    ];
    const points =
      boundedGraph === undefined
        ? [this.c2p(a, 0), ...inside(graph), this.c2p(b, 0)]
        : [...inside(graph), ...inside(boundedGraph).toReversed()];
    const area = Polygon(points, style).setOpacity(opacity);
    const first = typeof color === "string" ? color : (color[0] ?? BLUE);
    return area.setColor(first).setFill(first, { opacity }).setStroke(first, { opacity });
  }
  /** The angle of the tangent of `graph` at `x`, in coordinates (Manim `angle_of_tangent`). */
  angleOfTangent(x: number, graph: PlotMobject, dx = 1e-8): number {
    const [x0, y0] = this.inputToGraphCoords(x, graph);
    const [x1, y1] = this.inputToGraphCoords(x + dx, graph);
    return Math.atan2(y1 - y0, x1 - x0);
  }
  /** The slope of the tangent of `graph` at `x` (Manim `slope_of_tangent`). */
  slopeOfTangent(x: number, graph: PlotMobject, opts: { dx?: number } = {}): number {
    return Math.tan(this.angleOfTangent(x, graph, opts.dx));
  }
  /** The graph of the derivative of `graph` (Manim `plot_derivative_graph`). */
  plotDerivativeGraph(graph: PlotMobject, opts: StyleOptions & { xRange?: Range } = {}): PlotMobject {
    const { color = GREEN, ...rest } = opts;
    return this.plot((x) => this.slopeOfTangent(x, graph), { color, ...rest });
  }
  /** The graph of an antiderivative of `graph` through `yIntercept` at 0 (Manim
   * `plot_antiderivative_graph`), with the trapezoid rule on `samples` points. */
  plotAntiderivativeGraph(
    graph: PlotMobject,
    opts: StyleOptions & { yIntercept?: number; samples?: number; useVectorized?: boolean; xRange?: Range } = {},
  ): PlotMobject {
    const { yIntercept = 0, samples = 50, useVectorized: _, ...rest } = opts;
    const f = graph.underlyingFunction;
    const antiderivative = (x: number): number => {
      let sum = 0;
      for (let i = 1; i < samples; i++) {
        const [a, b] = [(x * (i - 1)) / (samples - 1), (x * i) / (samples - 1)];
        sum += ((f(a) + f(b)) / 2) * (b - a);
      }
      return sum + yIntercept;
    };
    return this.plot(antiderivative, rest);
  }
  /** The lines of a secant from `x` to `x + dx` (Manim `get_secant_slope_group`): `dxLine`,
   * `dfLine`, the labels and the secant line. */
  getSecantSlopeGroup(
    x: number,
    graph: Mobject,
    opts: {
      dx?: number;
      dxLineColor?: Color;
      dyLineColor?: Color;
      dxLabel?: string | number;
      dyLabel?: string | number;
      includeSecantLine?: boolean;
      secantLineColor?: Color;
      secantLineLength?: number;
    } = {},
  ): Mobject {
    const {
      dx = (this.xRange[1] - this.xRange[0]) / 10,
      dxLineColor = PURE_YELLOW,
      dyLineColor = graph.getStrokeColor(),
      dxLabel,
      dyLabel,
      includeSecantLine = true,
      secantLineColor = GREEN,
      secantLineLength = 10,
    } = opts;
    const p1 = this.inputToGraphPoint(x, graph);
    const p2 = this.inputToGraphPoint(x + dx, graph);
    const corner: Point = [p2[0], p1[1]];
    const dxLine = Line(p1, corner, { color: dxLineColor });
    const dfLine = Line(corner, p2, { color: dyLineColor });
    const group = VGroup(dxLine, dfLine);
    const labels: Mobject[] = [];
    const dxMob = dxLabel === undefined ? undefined : this.getXAxis().createLabelTex(dxLabel);
    const dyMob = dyLabel === undefined ? undefined : this.getXAxis().createLabelTex(dyLabel);
    for (const l of [dxMob, dyMob]) if (l !== undefined) labels.push(l);
    if (labels.length > 0) {
      const all = VGroup(labels);
      if (all.width > 0.8 * dxLine.width) all.width = 0.8 * dxLine.width;
      if (all.height > 0.8 * dfLine.height) all.height = 0.8 * dfLine.height;
    }
    if (dxMob !== undefined) {
      dxMob.nextTo(dxLine, mul(DOWN, Math.sign(dx)), { buff: dxMob.height / 2 }).setColor(dxLineColor);
      group.add(dxMob);
    }
    if (dyMob !== undefined) {
      dyMob.nextTo(dfLine, mul(RIGHT, Math.sign(dx)), { buff: dyMob.height / 2 }).setColor(dyLineColor);
      group.add(dyMob);
    }
    if (includeSecantLine) {
      const secant = Line(p1, p2, { color: secantLineColor });
      group.add(secant.scale(secantLineLength / secant.getLength()));
    }
    return group;
  }
  /** `numLines` vertical lines from the x axis to `graph` (Manim `get_vertical_lines_to_graph`). */
  getVerticalLinesToGraph(
    graph: Mobject,
    opts: Parameters<CoordinateSystem["getLineFromAxisToPoint"]>[2] & { xRange?: Range; numLines?: number } = {},
  ): Mobject {
    const { xRange = this.xRange, numLines = 20, ...rest } = opts;
    const xs = Array.from(
      { length: numLines },
      (_, i) => xRange[0] + ((xRange[1] - xRange[0]) * i) / Math.max(1, numLines - 1),
    );
    return VGroup(xs.map((x) => this.getVerticalLine(this.i2gp(x, graph), rest)));
  }
  /** A triangle under `xVal` on the x axis, a label and a vertical line to `graph` (Manim
   * `get_T_label`). */
  getTLabel(
    xVal: number,
    graph: Mobject,
    opts: {
      label?: string | number | Mobject;
      labelColor?: Color;
      triangleSize?: number;
      triangleColor?: Color;
      lineFunc?: (start: Point, end: Point, style: StyleOptions) => Mobject;
      lineColor?: Color;
    } = {},
  ): Mobject {
    const {
      label,
      labelColor,
      triangleSize = MED_SMALL_BUFF,
      triangleColor = WHITE,
      lineFunc = (a, b, s) => Line(a, b, s),
      lineColor = PURE_YELLOW,
    } = opts;
    const triangle = Triangle({ strokeWidth: 0 }).setFill(triangleColor, { opacity: 1 });
    triangle.height = triangleSize;
    triangle.moveTo(this.coordsToPoint(xVal, 0), { alignedEdge: UP });
    const group = VGroup();
    if (label !== undefined) {
      const t = this.getXAxis().createLabelTex(label);
      if (labelColor !== undefined) t.setColor(labelColor);
      group.add(t.nextTo(triangle, DOWN));
    }
    group.add(triangle, this.getVerticalLine(this.i2gp(xVal, graph), { color: lineColor, lineFunc }));
    return group;
  }
}

function isLabelDict(
  v: readonly number[] | Readonly<Record<number, string | number | Mobject>> | undefined,
): v is Readonly<Record<number, string | number | Mobject>> {
  return v !== undefined && !Array.isArray(v);
}

/** The point between `pa` and `pb` where a linear function with values `va` and `vb` is 0. */
function zeroCrossing(pa: Point, va: number, pb: Point, vb: number): Point {
  return lerp(pa, pb, va / (va - vb));
}

/** The segments where `f` is 0 on a `side` × `side` grid (marching squares). */
function marchingSquares(
  f: (x: number, y: number) => number,
  [x0, x1]: readonly [number, number],
  [y0, y1]: readonly [number, number],
  side: number,
): [Point, Point][] {
  const xs = Array.from({ length: side + 1 }, (_, i) => x0 + ((x1 - x0) * i) / side);
  const ys = Array.from({ length: side + 1 }, (_, j) => y0 + ((y1 - y0) * j) / side);
  const v = xs.map((x) => ys.map((y) => f(x, y)));
  const out: [Point, Point][] = [];
  for (let i = 0; i < side; i++) {
    for (let j = 0; j < side; j++) {
      const corners: [Point, number][] = [
        [[xs[i] ?? 0, ys[j] ?? 0], v[i]?.[j] ?? 0],
        [[xs[i + 1] ?? 0, ys[j] ?? 0], v[i + 1]?.[j] ?? 0],
        [[xs[i + 1] ?? 0, ys[j + 1] ?? 0], v[i + 1]?.[j + 1] ?? 0],
        [[xs[i] ?? 0, ys[j + 1] ?? 0], v[i]?.[j + 1] ?? 0],
      ];
      const hits: Point[] = [];
      for (let k = 0; k < 4; k++) {
        const [pa, va] = corners[k] ?? [[0, 0], 0];
        const [pb, vb] = corners[(k + 1) % 4] ?? [[0, 0], 0];
        if (va < 0 !== vb < 0) hits.push(zeroCrossing(pa, va, pb, vb));
      }
      if (hits.length === 2) out.push([hits[0] ?? [0, 0], hits[1] ?? [0, 0]]);
      if (hits.length === 4) out.push([hits[0] ?? [0, 0], hits[1] ?? [0, 0]], [hits[2] ?? [0, 0], hits[3] ?? [0, 0]]);
    }
  }
  return out;
}

/** A key of a point, for joining segments. */
function pointKey(p: Point): string {
  return `${p[0].toFixed(9)},${p[1].toFixed(9)}`;
}

/** Joins segments that share ends into paths. */
function joinSegments(segments: readonly [Point, Point][]): Point[][] {
  const ends = new Map<string, number[]>();
  segments.forEach(([a, b], i) => {
    for (const p of [a, b]) ends.set(pointKey(p), [...(ends.get(pointKey(p)) ?? []), i]);
  });
  const used = new Set<number>();
  const paths: Point[][] = [];
  segments.forEach((seg, i) => {
    if (used.has(i)) return;
    used.add(i);
    const path: Point[] = [seg[0], seg[1]];
    for (const forward of [true, false]) {
      for (;;) {
        const end = forward ? path.at(-1) : path[0];
        if (end === undefined) break;
        const next = (ends.get(pointKey(end)) ?? []).find((k) => !used.has(k));
        if (next === undefined) break;
        used.add(next);
        const [a, b] = segments[next] ?? [end, end];
        const other = pointKey(a) === pointKey(end) ? b : a;
        if (forward) path.push(other);
        else path.unshift(other);
      }
    }
    paths.push(path);
  });
  return paths;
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

/** The two axes of `opts`, with their origins at the frame origin. */
function axesOf(
  opts: AxesOptions,
  lengths: [number | undefined, number | undefined],
): [NumberLineMobject, NumberLineMobject] {
  const xRange = fullRange(opts.xRange ?? [-7, 7, 1]);
  const yRange = fullRange(opts.yRange ?? [-4, 4, 1]);
  const common: NumberLineOptions = { includeTip: opts.tips ?? true, numbersToExclude: [0], ...opts.axisConfig };
  const axis = (
    range: [number, number, number],
    own: NumberLineOptions,
    length: number | undefined,
  ): NumberLineMobject => {
    const line = NumberLine({
      ...common,
      ...own,
      xRange: range,
      ...(length === undefined ? {} : { length }),
      excludeOriginTick: true,
    });
    return line.shift(mul(line.n2p(originShift(range)), -1));
  };
  return [
    axis(xRange, { ...opts.xAxisConfig }, lengths[0]),
    axis(yRange, { rotation: PI / 2, labelDirection: LEFT, ...opts.yAxisConfig }, lengths[1]),
  ];
}

/** Two number lines: Manim's `Axes`. Its submobjects are the x axis and the y axis (after any
 * background lines). */
export class AxesMobject extends CoordinateSystem {
  /** The x axis (Manim `x_axis`). */
  xAxis: NumberLineMobject;
  /** The y axis (Manim `y_axis`). */
  yAxis: NumberLineMobject;

  constructor(handle: RawMobject, axes: [NumberLineMobject, NumberLineMobject], opts: CoordinateSystemOptions) {
    super(handle, opts);
    [this.xAxis, this.yAxis] = axes;
  }
  override copy(): AxesMobject {
    const handle = raw(this).copy();
    return new AxesMobject(handle, copiedAxes(this, handle), this);
  }
  override getAxes(): Mobject {
    return VGroup(this.xAxis, this.yAxis);
  }
  override getXAxis(): NumberLineMobject {
    return this.xAxis;
  }
  override getYAxis(): NumberLineMobject {
    return this.yAxis;
  }
  /** The point of the coordinates `(x, y)` (Manim `coords_to_point`). */
  override coordsToPoint(x: number, y: number): Point {
    const origin = this.xAxis.n2p(this.xAxis.scaling.function(originShift(this.xRange)));
    return add(this.xAxis.n2p(x), sub(this.yAxis.n2p(y), origin));
  }
  /** The coordinates of `point` (Manim `point_to_coords`). */
  override pointToCoords(point: Point): [number, number] {
    return [this.xAxis.p2n(point), this.yAxis.p2n(point)];
  }
  /** A polyline through the points `(x, y)` in `lineColor`, with a dot at each (Manim
   * `plot_line_graph`): a VDict with `line_graph` and `vertex_dots`. */
  plotLineGraph(
    xValues: readonly number[],
    yValues: readonly number[],
    opts: StyleOptions & {
      lineColor?: Color;
      addVertexDots?: boolean;
      vertexDotRadius?: number;
      vertexDotStyle?: StyleOptions;
    } = {},
  ): VDictMobject {
    const {
      lineColor = PURE_YELLOW,
      addVertexDots = true,
      vertexDotRadius = 0.08,
      vertexDotStyle = {},
      ...style
    } = opts;
    if (xValues.length !== yValues.length) wrong("plotLineGraph", "xValues and yValues must have the same length");
    const vertices = xValues.map((x, i) => this.c2p(x, yValues[i] ?? 0));
    const graph = styled(Polyline(vertices).setColor(lineColor), style);
    const result = VDict([["line_graph", graph]]);
    if (addVertexDots)
      result.set("vertex_dots", VGroup(vertices.map((p) => Dot(p, { radius: vertexDotRadius, ...vertexDotStyle }))));
    return result;
  }
}

/** The axes of a copy: the two NumberLine children of `handle`, in the places of `of`'s axes. */
function copiedAxes(of: AxesMobject, handle: RawMobject): [NumberLineMobject, NumberLineMobject] {
  const children = handle.children();
  const at = (axis: NumberLineMobject): NumberLineMobject => {
    const i = of.submobjects.indexOf(axis);
    const h = children[i];
    if (h === undefined) return wrong("Axes", "the axes have lost an axis");
    const w = wrap(h);
    return w instanceof NumberLineMobject ? w : axis.copy();
  };
  return [at(of.xAxis), at(of.yAxis)];
}

/** Axes as a type: what Axes returns. */
export type Axes = AxesMobject;

/** The axes, centred on the middle of the ranges. */
function centred<T extends AxesMobject>(axes: T): T {
  const [x, y] = [axes.xRange, axes.yRange];
  return axes.shift(mul(axes.c2p((x[0] + x[1]) / 2, (y[0] + y[1]) / 2), -1));
}

/** Two number lines that cross at the origin (Manim `Axes`): `Axes({ xRange: [0, 10, 1], yRange: [0, 100, 10] })`. */
export function Axes(opts: AxesOptions = {}): AxesMobject {
  const lengths: [number, number] = [opts.xLength ?? 12, opts.yLength ?? 6];
  const axes = axesOf(opts, lengths);
  return centred(
    new AxesMobject(engine.vGroup(axes.map(raw)), axes, { ...opts, xLength: lengths[0], yLength: lengths[1] }),
  );
}

// --- planes --------------------------------------------------------------------------------

/** A line style: the stroke options. */
export interface LineStyle {
  strokeColor?: Color;
  strokeWidth?: number;
  strokeOpacity?: number;
}

function lineStyle(mob: Mobject, s: LineStyle): void {
  mob.setStroke(s.strokeColor, {
    ...(s.strokeWidth === undefined ? {} : { width: s.strokeWidth }),
    ...(s.strokeOpacity === undefined ? {} : { opacity: s.strokeOpacity }),
  });
}

/** Manim's faded style: the numbers of the style halved. */
function halved(s: LineStyle): LineStyle {
  return {
    ...s,
    ...(s.strokeWidth === undefined ? {} : { strokeWidth: s.strokeWidth / 2 }),
    ...(s.strokeOpacity === undefined ? {} : { strokeOpacity: s.strokeOpacity / 2 }),
  };
}

/** The options of NumberPlane (Manim's keyword arguments) with those of Axes. */
export interface NumberPlaneOptions extends AxesOptions {
  /** True (the default): `applyFunction` makes the lines smooth after it maps them. */
  makeSmoothAfterApplyingFunctions?: boolean;
  backgroundLineStyle?: LineStyle;
  fadedLineStyle?: LineStyle;
  fadedLineRatio?: number;
}

/** A grid of lines on axes: Manim's `NumberPlane`. Its first submobjects are the faded lines
 * and the background lines. */
export class NumberPlaneMobject extends AxesMobject {
  /** The background lines (Manim `background_lines`). */
  get backgroundLines(): Mobject {
    return this.submobjects[1] ?? VGroup();
  }
  /** The faded lines (Manim `faded_lines`). */
  get fadedLines(): Mobject {
    return this.submobjects[0] ?? VGroup();
  }
  /** True (the default): `applyFunction` makes the lines smooth curves after it maps them
   * (Manim `make_smooth_after_applying_functions`). */
  makeSmoothAfterApplyingFunctions = true;
  override applyFunction(...args: Parameters<Mobject["applyFunction"]>): this {
    super.applyFunction(...args);
    if (this.makeSmoothAfterApplyingFunctions) makeSmooth(this);
    return this;
  }
  override copy(): NumberPlaneMobject {
    const handle = raw(this).copy();
    const c = new NumberPlaneMobject(handle, copiedAxes(this, handle), this);
    c.makeSmoothAfterApplyingFunctions = this.makeSmoothAfterApplyingFunctions;
    return c;
  }
  /** An arrow from the origin to the coordinates (Manim `get_vector`). With no coordinates, the
   * vector of the own path, as on every Mobject. */
  override getVector(): Point;
  override getVector(coords: readonly [number, number], opts?: Parameters<typeof Arrow>[2]): Mobject;
  override getVector(coords?: readonly [number, number], opts: Parameters<typeof Arrow>[2] = {}): Point | Mobject {
    if (coords === undefined) return super.getVector();
    return Arrow(this.c2p(0, 0), this.c2p(coords[0], coords[1]), { ...opts, buff: 0 });
  }
  /** Splits the curves of each part to at least `numInsertedCurves`, so that a function bends
   * the lines smoothly (Manim `prepare_for_nonlinear_transform`). */
  prepareForNonlinearTransform(numInsertedCurves = 50): this {
    return prepareForNonlinear(this, numInsertedCurves);
  }
}

/** Makes each path of `mob`'s family a smooth curve through its anchors, subpath by subpath
 * (Manim `make_smooth`). */
function makeSmooth(mob: Mobject): void {
  for (const part of mob.getFamily()) {
    const points = part.getPoints();
    const paths: Point[][] = [];
    for (let i = 0; i + 3 < points.length; i += 4) {
      const [a, , , b] = [points[i] ?? ORIGIN, 0, 0, points[i + 3] ?? ORIGIN];
      const last = paths.at(-1);
      const end = last?.at(-1);
      if (last !== undefined && end !== undefined && Math.hypot(end[0] - a[0], end[1] - a[1]) < 1e-9) last.push(b);
      else paths.push([a, b]);
    }
    const smooth = paths.flatMap((anchors) => {
      const [h1, h2] = getSmoothCubicBezierHandlePoints(anchors);
      return h1.flatMap((h, i): Point[] => [anchors[i] ?? ORIGIN, h, h2[i] ?? h, anchors[i + 1] ?? ORIGIN]);
    });
    if (smooth.length > 0) part.setPoints(smooth);
  }
}

function prepareForNonlinear<T extends Mobject>(mob: T, numInsertedCurves: number): T {
  for (const part of mob.getFamily()) {
    const points = part.getPoints();
    const curves = points.length / 4;
    if (curves > 0 && numInsertedCurves > curves) part.setPoints(insertCurves(points, numInsertedCurves - curves));
  }
  return mob;
}

/** The lines of a plane parallel to `along`, every `step` of `across` (Manim
 * `_get_lines_parallel_to_axis`): the bright lines and the faded ones. */
function parallelLines(
  along: NumberLineMobject,
  across: NumberLineMobject,
  freq: number,
  ratio: number,
): [Mobject[], Mobject[]] {
  const line = Line(along.getStart(), along.getEnd());
  const r = ratio === 0 ? 1 : ratio;
  const step = freq / r;
  const unit = mul(across.getUnitVector(), across.getUnitSize());
  let [xMin, xMax] = across.xRange;
  if (across.xRange[0] > 0 && xMin < 0) [xMin, xMax] = [0, Math.abs(xMin) + Math.abs(xMax)];
  const bright: Mobject[] = [];
  const faded: Mobject[] = [];
  const ranges = [
    [0],
    arange(step, Math.min(xMax - xMin, xMax), step),
    arange(-step, Math.max(xMin - xMax, xMin), -step),
  ];
  for (const inputs of ranges) {
    inputs.forEach((x, k) => {
      const l = line.copy().shift(mul(unit, x));
      if ((k + 1) % r === 0) bright.push(l);
      else faded.push(l);
    });
  }
  return [bright, faded];
}

/** Puts the background and faded lines behind the axes. */
function withLines(
  axes: [NumberLineMobject, NumberLineMobject],
  lines: [Mobject[], Mobject[]],
  bg: LineStyle,
  faded: LineStyle | undefined,
): RawMobject {
  const background = VGroup(lines[0]);
  const fadedLines = VGroup(lines[1]);
  lineStyle(background, bg);
  lineStyle(fadedLines, faded ?? halved(bg));
  return engine.vGroup([raw(fadedLines), raw(background), ...axes.map(raw)]);
}

/** Manim's `NumberPlane(opts)`: the frame's grid by default, blue background lines every step. */
export function NumberPlane(opts: NumberPlaneOptions = {}): NumberPlaneMobject {
  const {
    backgroundLineStyle = {},
    fadedLineStyle,
    fadedLineRatio = 1,
    makeSmoothAfterApplyingFunctions = true,
    ...axesOptions
  } = opts;
  const o: AxesOptions = {
    xRange: [-FRAME_WIDTH / 2, FRAME_WIDTH / 2, 1],
    yRange: [-FRAME_HEIGHT / 2, FRAME_HEIGHT / 2, 1],
    ...axesOptions,
    axisConfig: {
      strokeWidth: 2,
      includeTicks: false,
      includeTip: false,
      lineToNumberBuff: SMALL_BUFF,
      labelDirection: DR,
      fontSize: 24,
      ...axesOptions.axisConfig,
    },
    yAxisConfig: { labelDirection: DR, ...axesOptions.yAxisConfig },
  };
  const axes = axesOf(o, [o.xLength, o.yLength]);
  const [x, y] = axes;
  const xLines = parallelLines(x, y, y.xRange[2], fadedLineRatio);
  const yLines = parallelLines(y, x, x.xRange[2], fadedLineRatio);
  const bg: LineStyle = { strokeColor: BLUE_D, strokeWidth: 2, strokeOpacity: 1, ...backgroundLineStyle };
  const handle = withLines(
    axes,
    [
      [...xLines[0], ...yLines[0]],
      [...xLines[1], ...yLines[1]],
    ],
    bg,
    fadedLineStyle,
  );
  const plane = new NumberPlaneMobject(handle, axes, o);
  plane.makeSmoothAfterApplyingFunctions = makeSmoothAfterApplyingFunctions;
  return centred(plane);
}

/** Manim's `ComplexPlane`: a NumberPlane whose points are complex numbers `[re, im]`. */
export class ComplexPlaneMobject extends NumberPlaneMobject {
  /** The point of `number` (Manim `number_to_point`). */
  numberToPoint(number: number | readonly [number, number]): Point {
    const [re, im] = typeof number === "number" ? [number, 0] : number;
    return this.coordsToPoint(re, im);
  }
  n2p(number: number | readonly [number, number]): Point {
    return this.numberToPoint(number);
  }
  /** The complex number `[re, im]` at `point` (Manim `point_to_number`). */
  pointToNumber(point: Point): [number, number] {
    return this.pointToCoords(point);
  }
  p2n(point: Point): [number, number] {
    return this.pointToNumber(point);
  }
  /** A number at each value: on the x axis for a real value, on the y axis with `i` for an
   * imaginary one (Manim `get_coordinate_labels`). By default, at each tick. */
  getCoordinateLabels(...numbers: (number | readonly [number, number] | DecimalNumberOptions)[]): Mobject {
    const values = numbers.filter(
      (n): n is number | readonly [number, number] => typeof n === "number" || Array.isArray(n),
    );
    const opts = numbers.find((n): n is DecimalNumberOptions => typeof n === "object" && !Array.isArray(n)) ?? {};
    const shown =
      values.length > 0
        ? values
        : [
            ...this.getXAxis().getTickRange(),
            ...this.getYAxis()
              .getTickRange()
              .filter((y) => y !== 0)
              .map((y): [number, number] => [0, y]),
          ];
    const labels = VGroup(
      shown.map((z) => {
        const [re, im] = typeof z === "number" ? [z, 0] : z;
        return Math.abs(im) > Math.abs(re)
          ? this.getYAxis().getNumberMobject(im, { ...opts, unit: "i" })
          : this.getXAxis().getNumberMobject(re, opts);
      }),
    );
    this.coordinateLabels = labels;
    return labels;
  }
  /** Adds `getCoordinateLabels(...numbers)` (Manim `add_coordinates`). */
  override addCoordinates(
    ...numbers: (
      | number
      | readonly number[]
      | Readonly<Record<number, string | number | Mobject>>
      | DecimalNumberOptions
      | undefined
    )[]
  ): this {
    const parts = numbers.flatMap((n): (number | readonly [number, number] | DecimalNumberOptions)[] => {
      if (n === undefined) return [];
      if (typeof n === "number") return [n];
      if (Array.isArray(n)) return [[n[0] ?? 0, n[1] ?? 0]];
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- an object that is not an array is the options
      return [n as DecimalNumberOptions];
    });
    return this.add(this.getCoordinateLabels(...parts));
  }
  override copy(): ComplexPlaneMobject {
    const handle = raw(this).copy();
    const c = new ComplexPlaneMobject(handle, copiedAxes(this, handle), this);
    c.makeSmoothAfterApplyingFunctions = this.makeSmoothAfterApplyingFunctions;
    return c;
  }
}

/** Manim's `ComplexPlane(opts)`: the options of NumberPlane. */
export function ComplexPlane(opts: NumberPlaneOptions = {}): ComplexPlaneMobject {
  const plane = NumberPlane(opts);
  const handle = raw(plane).copy();
  const c = new ComplexPlaneMobject(handle, copiedAxes(plane, handle), plane);
  c.makeSmoothAfterApplyingFunctions = plane.makeSmoothAfterApplyingFunctions;
  return c;
}

/** The units of the azimuth labels of a PolarPlane. */
export type AzimuthUnits = "PI radians" | "TAU radians" | "degrees" | "gradians" | null;

/** The options of PolarPlane (Manim's keyword arguments). */
export interface PolarPlaneOptions extends Omit<AxesOptions, "xRange" | "yRange" | "xLength" | "yLength"> {
  /** True (the default): `applyFunction` makes the lines smooth after it maps them. */
  makeSmoothAfterApplyingFunctions?: boolean;
  radiusMax?: number;
  /** The width and height; by default 2 units for each unit of radius. */
  size?: number;
  radiusStep?: number;
  /** The number of azimuth lines in a turn. */
  azimuthStep?: number;
  azimuthUnits?: AzimuthUnits;
  azimuthCompactFraction?: boolean;
  azimuthOffset?: number;
  azimuthDirection?: "CCW" | "CW";
  azimuthLabelBuff?: number;
  azimuthLabelFontSize?: number;
  radiusConfig?: NumberLineOptions;
  backgroundLineStyle?: LineStyle;
  fadedLineStyle?: LineStyle;
  fadedLineRatio?: number;
}

/** The fraction nearest to `x` with a denominator up to `max` (Python's `limit_denominator`). */
function fraction(x: number, max: number): [number, number] {
  let best: [number, number] = [Math.round(x), 1];
  for (let d = 1; d <= max; d++) {
    const n = Math.round(x * d);
    if (Math.abs(n / d - x) < Math.abs(best[0] / best[1] - x) - 1e-12) best = [n, d];
  }
  const g = (a: number, b: number): number => (b === 0 ? Math.abs(a) : g(b, a % b));
  const k = g(best[0], best[1]) || 1;
  return [best[0] / k, best[1] / k];
}

/** Circles and rays on axes: Manim's `PolarPlane`. */
export class PolarPlaneMobject extends AxesMobject {
  readonly #p: PolarSettings;

  constructor(
    handle: RawMobject,
    axes: [NumberLineMobject, NumberLineMobject],
    opts: CoordinateSystemOptions,
    polar: PolarSettings,
  ) {
    super(handle, axes, opts);
    this.#p = polar;
  }
  /** True (the default): `applyFunction` makes the lines smooth curves after it maps them
   * (Manim `make_smooth_after_applying_functions`). */
  makeSmoothAfterApplyingFunctions = true;
  override applyFunction(...args: Parameters<Mobject["applyFunction"]>): this {
    super.applyFunction(...args);
    if (this.makeSmoothAfterApplyingFunctions) makeSmooth(this);
    return this;
  }
  override copy(): PolarPlaneMobject {
    const handle = raw(this).copy();
    const c = new PolarPlaneMobject(handle, copiedAxes(this, handle), this, this.#p);
    c.makeSmoothAfterApplyingFunctions = this.makeSmoothAfterApplyingFunctions;
    return c;
  }
  /** An arrow from the origin to the coordinates (Manim `get_vector`). With no coordinates, the
   * vector of the own path, as on every Mobject. */
  override getVector(): Point;
  override getVector(coords: readonly [number, number], opts?: Parameters<typeof Arrow>[2]): Mobject;
  override getVector(coords?: readonly [number, number], opts: Parameters<typeof Arrow>[2] = {}): Point | Mobject {
    if (coords === undefined) return super.getVector();
    return Arrow(this.c2p(0, 0), this.c2p(coords[0], coords[1]), { ...opts, buff: 0 });
  }
  prepareForNonlinearTransform(numInsertedCurves = 50): this {
    return prepareForNonlinear(this, numInsertedCurves);
  }
  /** The label of the angle `number` (a fraction of a turn) in π or τ (Manim `get_radian_label`). */
  getRadianLabel(number: number, opts: { fontSize?: number; color?: Color } = {}): Mobject {
    const { fontSize = 24, ...rest } = opts;
    const unit = this.#p.azimuthUnits === "TAU radians" ? "\\tau" : "\\pi";
    const [n, d] = fraction(number * (this.#p.azimuthUnits === "TAU radians" ? 1 : 2), 100);
    const compact = this.#p.azimuthCompactFraction;
    const s =
      n === 0
        ? "0"
        : n === 1 && d === 1
          ? unit
          : n === 1
            ? compact
              ? `\\tfrac{${unit}}{${String(d)}}`
              : `\\tfrac{1}{${String(d)}}${unit}`
            : d === 1
              ? `${String(n)}${unit}`
              : compact
                ? `\\tfrac{${String(n)}${unit}}{${String(d)}}`
                : `\\tfrac{${String(n)}}{${String(d)}}${unit}`;
    return MathTex(s, { fontSize, ...rest });
  }
  /** The radius numbers and the azimuth labels (Manim `get_coordinate_labels`). */
  getCoordinateLabels(rValues?: readonly number[], aValues?: readonly number[]): Mobject {
    const radii =
      rValues ??
      this.getXAxis()
        .getTickRange()
        .filter((r) => r >= 0);
    const turns = aValues ?? arange(0, 1, 1 / this.#p.azimuthStep);
    const rMobs = this.getXAxis().addNumbers(radii).numbers;
    const d = this.#p.azimuthDirection === "CW" ? -1 : 1;
    const r = this.getRight()[0];
    const fs = this.#p.azimuthLabelFontSize;
    const labels = turns.map((i) => {
      const angle = d * i * TAU + this.#p.azimuthOffset;
      const point: Point = [r * Math.cos(angle), r * Math.sin(angle)];
      const units = this.#p.azimuthUnits;
      const text =
        units === "PI radians" || units === "TAU radians"
          ? this.getRadianLabel(i, { fontSize: fs })
          : units === "degrees"
            ? MathTex(`${String(Number((360 * i).toPrecision(6)))}^{\\circ}`, { fontSize: fs })
            : units === "gradians"
              ? MathTex(`${String(Number((400 * i).toPrecision(6)))}^{g}`, { fontSize: fs })
              : MathTex(String(Number(i.toPrecision(6))), { fontSize: fs });
      return text.nextTo(point, point, { alignedEdge: point, buff: this.#p.azimuthLabelBuff });
    });
    const all = VGroup(rMobs, VGroup(labels));
    this.coordinateLabels = all;
    return all;
  }
  /** Adds `getCoordinateLabels(rValues, aValues)` (Manim `add_coordinates`). */
  /** Adds the labels of `getCoordinateLabels(rValues, aValues)` (Manim `add_coordinates`). */
  override addCoordinates(rValues?: readonly number[], aValues?: readonly number[]): this {
    return this.add(this.getCoordinateLabels(rValues, aValues));
  }
}

type PolarSettings = Required<
  Pick<
    PolarPlaneOptions,
    | "azimuthStep"
    | "azimuthCompactFraction"
    | "azimuthOffset"
    | "azimuthDirection"
    | "azimuthLabelBuff"
    | "azimuthLabelFontSize"
  >
> & {
  azimuthUnits: AzimuthUnits;
};

/** Manim's `PolarPlane(opts)`: circles every `radiusStep` and `azimuthStep` rays. */
export function PolarPlane(opts: PolarPlaneOptions = {}): PolarPlaneMobject {
  const {
    radiusMax = FRAME_HEIGHT / 2,
    size,
    radiusStep = 1,
    azimuthUnits = "PI radians",
    azimuthCompactFraction = true,
    azimuthOffset = 0,
    azimuthDirection = "CCW",
    azimuthLabelBuff = SMALL_BUFF,
    azimuthLabelFontSize = 24,
    radiusConfig = {},
    backgroundLineStyle = {},
    fadedLineStyle,
    fadedLineRatio = 1,
    makeSmoothAfterApplyingFunctions = true,
    ...axesOptions
  } = opts;
  const steps: Record<string, number> = { "PI radians": 20, "TAU radians": 20, degrees: 36, gradians: 40, null: 1 };
  const azimuthStep = opts.azimuthStep ?? steps[String(azimuthUnits)] ?? 1;
  const o: AxesOptions = {
    ...axesOptions,
    xRange: [-radiusMax, radiusMax, radiusStep],
    yRange: [-radiusMax, radiusMax, radiusStep],
    ...(size === undefined ? {} : { xLength: size, yLength: size }),
    axisConfig: {
      strokeWidth: 2,
      includeTicks: false,
      includeTip: false,
      lineToNumberBuff: SMALL_BUFF,
      labelDirection: DL,
      fontSize: 24,
      ...radiusConfig,
    },
  };
  const axes = axesOf(o, [size, size]);
  const [x] = axes;
  const r = fadedLineRatio === 0 ? 1 : fadedLineRatio;
  const rstep = x.xRange[2] / r;
  const astep = TAU / azimuthStep / r;
  const unit = x.getUnitSize();
  const bright: Mobject[] = [];
  const faded: Mobject[] = [];
  arange(0, x.xRange[1] + rstep, rstep).forEach((radius, k) => {
    (k % r === 0 ? bright : faded).push(Circle({ radius: Math.max(radius * unit, 1e-6) }));
  });
  const center = ORIGIN;
  const ray = Line(center, x.getEnd());
  const rays: [Mobject[], Mobject[]] = [[], []];
  arange(0, TAU, astep).forEach((a, k) => {
    rays[k % r === 0 ? 0 : 1].push(ray.copy().rotate(a + azimuthOffset, { aboutPoint: center }));
  });
  const bg: LineStyle = { strokeColor: BLUE_D, strokeWidth: 2, strokeOpacity: 1, ...backgroundLineStyle };
  const handle = withLines(
    axes,
    [
      [...rays[0], ...bright],
      [...rays[1], ...faded],
    ],
    bg,
    fadedLineStyle,
  );
  const settings: PolarSettings = {
    azimuthStep,
    azimuthUnits,
    azimuthCompactFraction,
    azimuthOffset,
    azimuthDirection,
    azimuthLabelBuff,
    azimuthLabelFontSize,
  };
  const plane = new PolarPlaneMobject(handle, axes, o, settings);
  plane.makeSmoothAfterApplyingFunctions = makeSmoothAfterApplyingFunctions;
  return centred(plane);
}

// --- charts ----------------------------------------------------------------------------------

/** The options of BarChart (Manim's keyword arguments) with those of Axes. */
export interface BarChartOptions extends AxesOptions {
  barNames?: readonly string[];
  barColors?: readonly Color[];
  barWidth?: number;
  barFillOpacity?: number;
  barStrokeWidth?: number;
}

/** Bars on axes: Manim's `BarChart`. */
export class BarChartMobject extends AxesMobject {
  /** The bars (Manim `bars`). */
  bars: Mobject = VGroup();
  /** The values of the bars (Manim `values`). */
  values: number[] = [];
  barColors: readonly Color[] = [];
  barWidth = 0.6;
  barFillOpacity = 0.7;
  barStrokeWidth = 3;

  /** A label with the value over each bar, in the colour of the bar (Manim `get_bar_labels`). */
  getBarLabels(
    opts: { color?: Color; fontSize?: number; buff?: number; labelConstructor?: LabelConstructor } = {},
  ): Mobject {
    const { color, fontSize = 24, buff = MED_SMALL_BUFF, labelConstructor = (t: string) => Tex(t) } = opts;
    return VGroup(
      this.bars.submobjects.map((bar, i) => {
        const value = this.values[i] ?? 0;
        const label = labelConstructor(String(value), { fontSize }).setColor(color ?? bar.getFillColor());
        if (label.fontSize > 0) label.scale(fontSize / label.fontSize);
        return label.nextTo(bar, value >= 0 ? UP : DOWN, { buff });
      }),
    );
  }
  /** Stretches the bars to new values (Manim `change_bar_values`). */
  changeBarValues(values: readonly number[], updateColors = true): this {
    values.forEach((value, i) => {
      const bar = this.bars.submobjects[i];
      const old = this.values[i];
      if (bar === undefined || old === undefined) return;
      let edge = old > 0 ? DOWN : UP;
      const limit = old > 0 ? bar.getBottom() : bar.getTop();
      if (old !== 0) {
        const quotient = value / old;
        if (quotient < 0) edge = old > 0 ? UP : DOWN;
        bar.stretchToFitHeight(Math.max(Math.abs(quotient) * bar.height, 1e-9));
        bar.moveTo(limit, { alignedEdge: edge });
      } else {
        const fresh = this.createBar(i, value);
        bar.become(fresh);
      }
      this.values[i] = value;
    });
    if (updateColors) this.#updateColors();
    return this;
  }
  /** The bar of `value` at position `barNumber` (Manim `_create_bar`). */
  createBar(barNumber: number, value: number): Mobject {
    const h = Math.abs(this.c2p(0, value)[1] - this.c2p(0, 0)[1]);
    const w = this.c2p(this.barWidth, 0)[0] - this.c2p(0, 0)[0];
    const bar = Rectangle({
      height: Math.max(h, 1e-9),
      width: w,
      strokeWidth: this.barStrokeWidth,
      fillOpacity: this.barFillOpacity,
    });
    return bar.nextTo(this.c2p(barNumber + 0.5, 0), value >= 0 ? UP : DOWN, { buff: 0 });
  }
  #updateColors(): void {
    const colors = gradientColors(this.barColors, this.bars.length);
    this.bars.submobjects.forEach((bar, i) => bar.setColor(colors[i] ?? WHITE));
  }
  /** Makes and colours the bars. */
  addBars(): void {
    this.values.forEach((v, i) => this.bars.add(this.createBar(i, v)));
    this.#updateColors();
  }
}

/** Manim's `BarChart(values, opts)`: a bar for each value, with the names under the x axis. */
export function BarChart(values: readonly number[], opts: BarChartOptions = {}): BarChartMobject {
  const {
    barNames,
    barColors = ["#003f5c", "#58508d", "#bc5090", "#ff6361", "#ffa600"],
    barWidth = 0.6,
    barFillOpacity = 0.7,
    barStrokeWidth = 3,
    ...axesOptions
  } = opts;
  if (values.length === 0) wrong("BarChart", "values is empty");
  const yLength = axesOptions.yLength ?? FRAME_HEIGHT - 4;
  const max = Math.max(...values);
  const step = Math.round((max / yLength) * 100) / 100 || 1;
  const yRange: Range =
    axesOptions.yRange === undefined
      ? [Math.min(0, ...values), Math.max(0, max), step]
      : axesOptions.yRange.length === 2
        ? [axesOptions.yRange[0], axesOptions.yRange[1], step]
        : axesOptions.yRange;
  const xLength = axesOptions.xLength ?? Math.min(values.length, FRAME_WIDTH - 2);
  const o: AxesOptions = {
    ...axesOptions,
    xRange: [0, values.length, 1],
    yRange,
    xLength,
    yLength,
    tips: axesOptions.tips ?? false,
    xAxisConfig: { fontSize: 24, labelConstructor: (t) => Tex(t), ...axesOptions.xAxisConfig },
    yAxisConfig: { includeNumbers: true, ...axesOptions.yAxisConfig },
  };
  const axes = axesOf(o, [xLength, yLength]);
  const chart = centred(new BarChartMobject(engine.vGroup(axes.map(raw)), axes, o));
  chart.values = [...values];
  chart.barColors = barColors;
  chart.barWidth = barWidth;
  chart.barFillOpacity = barFillOpacity;
  chart.barStrokeWidth = barStrokeWidth;
  chart.addBars();
  const children = chart.submobjects;
  chart.remove(...children);
  chart.add(chart.bars, ...children);
  if (barNames !== undefined) {
    const x = chart.xAxis;
    const labels = barNames.map((name, i) => {
      const label = x.labelConstructor(name, { fontSize: x.fontSize });
      if (label.fontSize > 0) label.scale(x.fontSize / label.fontSize);
      return label.nextTo(x.numberToPoint(i + 0.5), (values[i] ?? 0) < 0 ? UP : DOWN, { buff: x.lineToNumberBuff });
    });
    x.add(VGroup(labels));
  }
  return chart;
}

/** A rectangle that divides into parts: Manim's `SampleSpace`. */
export class SampleSpaceMobject extends Mobject {
  defaultLabelScaleVal = 1;
  /** The parts of `divideHorizontally` (Manim `horizontal_parts`). */
  horizontalParts: Mobject | undefined;
  /** The parts of `divideVertically` (Manim `vertical_parts`). */
  verticalParts: Mobject | undefined;
  /** The title of `addTitle`. */
  title: Mobject | undefined;
  /** The label of `addLabel`. */
  label: string | undefined;
  readonly #marks = new WeakMap<Mobject, { braces: Mobject; labels: Mobject }>();

  /** A `Tex` title above the space, at most as wide (Manim `add_title`). */
  addTitle(title = "Sample space", buff = MED_SMALL_BUFF): this {
    const t = Tex(title);
    if (t.width > this.width) t.width = this.width;
    this.title = t.nextTo(this, UP, { buff });
    return this.add(t);
  }
  addLabel(label: string): this {
    this.label = label;
    return this;
  }
  /** The probabilities with the rest of 1 at the end (Manim `complete_p_list`). */
  completePList(pList: number | readonly number[]): number[] {
    const list = typeof pList === "number" ? [pList] : [...pList];
    const rest = 1 - list.reduce((a, b) => a + b, 0);
    return Math.abs(rest) > 1e-8 ? [...list, rest] : list;
  }
  /** Parts of the space along axis `dim` (0 x, 1 y), sized by the probabilities (Manim
   * `get_division_along_dimension`). */
  getDivisionAlongDimension(
    pList: number | readonly number[],
    dim: number,
    colors: readonly Color[],
    vect: Point,
  ): Mobject {
    const list = this.completePList(pList);
    const palette = gradientColors(colors, list.length);
    let last = this.getEdgeCenter(mul(vect, -1));
    const parts = list.map((factor, i) => {
      const part = SampleSpace().setFill(palette[i] ?? WHITE, { opacity: 1 });
      part.replace(this, { stretch: true });
      part.stretch(factor, dim);
      part.moveTo(last, { alignedEdge: mul(vect, -1) });
      last = part.getEdgeCenter(vect);
      return part;
    });
    return VGroup(parts);
  }
  getHorizontalDivision(
    pList: number | readonly number[],
    colors: readonly Color[] = [GREEN_E, BLUE_E],
    vect: Point = DOWN,
  ): Mobject {
    return this.getDivisionAlongDimension(pList, 1, colors, vect);
  }
  getVerticalDivision(
    pList: number | readonly number[],
    colors: readonly Color[] = [MAROON_B, YELLOW],
    vect: Point = RIGHT,
  ): Mobject {
    return this.getDivisionAlongDimension(pList, 0, colors, vect);
  }
  divideHorizontally(pList: number | readonly number[], colors?: readonly Color[], vect?: Point): this {
    this.horizontalParts = this.getHorizontalDivision(pList, colors, vect);
    return this.add(this.horizontalParts);
  }
  divideVertically(pList: number | readonly number[], colors?: readonly Color[], vect?: Point): this {
    this.verticalParts = this.getVerticalDivision(pList, colors, vect);
    return this.add(this.verticalParts);
  }
  /** A brace and a label on each part (Manim `get_subdivision_braces_and_labels`). A string
   * label is a `MathTex`. */
  getSubdivisionBracesAndLabels(
    parts: Mobject,
    labels: readonly (string | Mobject)[],
    direction: Point,
    opts: { buff?: number; minNumQuads?: number } = {},
  ): Mobject {
    const { buff = SMALL_BUFF } = opts;
    const braces = VGroup();
    const labelMobs = VGroup();
    parts.submobjects.forEach((part, i) => {
      const label = labels[i];
      if (label === undefined) return;
      const brace = Brace(part, direction, { buff });
      const mob = label instanceof Mobject ? label : MathTex(label).scale(this.defaultLabelScaleVal);
      mob.nextTo(brace, direction, { buff });
      braces.add(brace);
      labelMobs.add(mob);
    });
    this.#marks.set(parts, { braces, labels: labelMobs });
    return VGroup(braces, labelMobs);
  }
  getSideBracesAndLabels(
    labels: readonly (string | Mobject)[],
    direction: Point = LEFT,
    opts: { buff?: number } = {},
  ): Mobject {
    const parts =
      this.horizontalParts ??
      wrong("getSideBracesAndLabels", "the space has no horizontal parts", "call divideHorizontally first");
    return this.getSubdivisionBracesAndLabels(parts, labels, direction, opts);
  }
  getTopBracesAndLabels(labels: readonly (string | Mobject)[], opts: { buff?: number } = {}): Mobject {
    const parts =
      this.verticalParts ??
      wrong("getTopBracesAndLabels", "the space has no vertical parts", "call divideVertically first");
    return this.getSubdivisionBracesAndLabels(parts, labels, UP, opts);
  }
  getBottomBracesAndLabels(labels: readonly (string | Mobject)[], opts: { buff?: number } = {}): Mobject {
    const parts =
      this.verticalParts ??
      wrong("getBottomBracesAndLabels", "the space has no vertical parts", "call divideVertically first");
    return this.getSubdivisionBracesAndLabels(parts, labels, DOWN, opts);
  }
  /** Adds the braces and labels of the parts (Manim `add_braces_and_labels`). */
  addBracesAndLabels(): this {
    for (const parts of [this.horizontalParts, this.verticalParts]) {
      const marks = parts === undefined ? undefined : this.#marks.get(parts);
      if (marks !== undefined) this.add(marks.braces, marks.labels);
    }
    return this;
  }
}

/** Manim's `SampleSpace(opts)`: a dark grey 3 × 3 square. */
export function SampleSpace(
  opts: {
    height?: number;
    width?: number;
    fillColor?: Color;
    fillOpacity?: number;
    strokeWidth?: number;
    strokeColor?: Color;
    defaultLabelScaleVal?: number;
  } = {},
): SampleSpaceMobject {
  const {
    height = 3,
    width = 3,
    fillColor = DARK_GREY,
    fillOpacity = 1,
    strokeWidth = 0.5,
    strokeColor = LIGHT_GREY,
    defaultLabelScaleVal = 1,
  } = opts;
  const rect = Rectangle({ height, width, fillColor, fillOpacity, strokeWidth, strokeColor });
  const space = new SampleSpaceMobject(raw(rect));
  space.defaultLabelScaleVal = defaultLabelScaleVal;
  return space;
}
