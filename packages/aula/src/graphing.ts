// Manim CE's graphing mobjects: the scales (LinearBase, LogBase), NumberLine, UnitInterval,
// CoordinateSystem, Axes, NumberPlane, PolarPlane, ComplexPlane, BarChart and SampleSpace.
// The engine draws a number line (its line, ticks, numbers and tip); the rest is built here
// from engine shapes.
import { engine, register } from "./run-engine.ts";
import {
  type DecimalNumberMobject,
  type DecimalNumberOptions,
  type StyleOptions,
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
  polyline,
  RIGHT,
  SMALL_BUFF,
  TAU,
  Tex,
  UP,
  UR,
  VGroup,
  WHITE,
  ink,
  add,
  numberSettings,
  numberStyle,
  mul,
  norm,
  raw,
  sub,
  wrap,
  oneOf,
  wrong,
  styled,
  YELLOW,
  PURE_YELLOW,
} from "./engine.ts";
import { type Color, type Point, type MobjectHandle } from "aula-engine";
import { BLUE, BLUE_D, BLUE_E, GREEN, GREEN_E, MAROON_B, DARK_GREY, LIGHT_GREY } from "./generated/colors-palette.ts";
import { Brace, type LabelConstructor } from "./braces.ts";
import {
  Arrow,
  ArrowTipMobject,
  DashedLine,
  Dot,
  ImplicitFunction,
  Line,
  LineMobject,
  Polygon,
  Rectangle,
  Triangle,
  type TipShape,
} from "./geometry.ts";
import { ManimColor, type ParsableManimColor } from "./colors.ts";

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
  getCustomLabels?:
    | ((valRange: readonly number[], unitDecimalPlaces?: number | null | undefined) => Mobject[])
    | null
    | undefined;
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
    unitDecimalPlaces?: number | null | undefined,
    baseConfig: { fontSize?: number | null | undefined } = {},
  ): Mobject[] {
    const places = unitDecimalPlaces ?? 0;
    return valRange.map((v) =>
      MathTex(`${String(this.base)}^{${this.inverseFunction(v).toFixed(places)}}`, baseConfig),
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
  xRange?: Range | null | undefined;
  /** The length of the line. Without it, each unit is `unitSize` long. */
  length?: number | null | undefined;
  unitSize?: number | null | undefined;
  includeTicks?: boolean | null | undefined;
  /** Half the height of a tick. */
  tickSize?: number | null | undefined;
  numbersWithElongatedTicks?: readonly number[] | null | undefined;
  longerTickMultiple?: number | null | undefined;
  excludeOriginTick?: boolean | null | undefined;
  /** The angle of the line, in radians. */
  rotation?: number | null | undefined;
  strokeWidth?: number | null | undefined;
  color?: Color | null | undefined;
  includeTip?: boolean | null | undefined;
  tipWidth?: number | null | undefined;
  tipHeight?: number | null | undefined;
  /** A number at each tick. */
  includeNumbers?: boolean | null | undefined;
  /** The size of the numbers. */
  fontSize?: number | null | undefined;
  labelDirection?: Point | null | undefined;
  /** Makes the labels of `addLabels` and of the axis labels. */
  labelConstructor?: LabelConstructor | null | undefined;
  /** The scale of the values (Manim `scaling`): `m.LinearBase()` (the default) or `m.LogBase()`. */
  scaling?: Scale | null | undefined;
  /** The shape of the tip, such as `m.StealthTip` (default: a filled triangle). */
  tipShape?: TipShape | null | undefined;
  lineToNumberBuff?: number | null | undefined;
  /** Manim's `decimal_number_config`: the options of the numbers. */
  decimalNumberConfig?: DecimalNumberOptions | null | undefined;
  numbersToExclude?: readonly number[] | null | undefined;
  /** Numbers at these values instead of at the ticks. */
  numbersToInclude?: readonly number[] | null | undefined;
}

/** Manim's `_decimal_places_from_step`: the digits after the point of the step. */
function placesOf(step: number): number {
  const s = String(step);
  return s.includes(".") ? (s.split(".")[1]?.length ?? 0) : 0;
}

/** NumPy's `arange(start, stop, step)` of the range `param` of `call`. */
function arange(call: string, param: string, start: number, stop: number, step: number): number[] {
  return Array.from(engine().arange(call, param, [start, stop, step]));
}

/** An error when a label shows `x` as another number: the step of the range gives the labels `places` decimal places, and
 * `x` has more. A small error of a computed number (0.1 + 0.2) is not one. */
function checkPlaces(x: number, places: number): void {
  if (!Number.isFinite(x) || Math.abs(x - Number(x.toFixed(places))) <= 1e-9 * Math.max(1, Math.abs(x))) return;
  const written = Number(x.toPrecision(9));
  wrong(
    "NumberLine",
    `the number ${String(written)} has more decimal places than its label shows: the step of xRange gives the labels ${String(places)}`,
    `give the decimal places of the labels: decimalNumberConfig: { numDecimalPlaces: ${String(Math.min(placesOf(written), 3))} }`,
  );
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
  /** The author gave the decimal places of the labels. Without them, a number with more is an error. */
  placesGiven: boolean;
  numbersToExclude: readonly number[];
  numbersToInclude: readonly number[] | undefined | null;
  scaling: Scale;
  labelConstructor: LabelConstructor;
}

const defaultLabel: LabelConstructor = MathTex;

/** The names of the functions that read the ends of an axis one time, for many points. A symbol: Manim has no such
 * method. */
const POINTS_NOW = Symbol("aula.pointsNow");
/** The method of a line or of axes that tells if a coordinate has a point: 0 has none on a logarithmic axis. */
const HAS_POINT = Symbol("aula.hasPoint");
const NUMBERS_NOW = Symbol("aula.numbersNow");
const DEFAULT_NUMBERS = Symbol("aula.defaultNumbers");

/** A number line: Manim's `NumberLine`, a `Line`. Its own path is the line; its submobjects
 * are the tip (with `includeTip`), the ticks, the numbers and the labels of `addLabels`. As in
 * Manim, the line stops at the base of the tip, and `getEnd()` is the tip point. */
export class NumberLineMobject extends LineMobject {
  readonly #s: LineSettings;
  #labels: Mobject | undefined | null;

  constructor(handle: MobjectHandle, settings: LineSettings) {
    super(handle);
    this.#s = settings;
  }
  override copy(): this {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a copy of this NumberLine
    const c = new NumberLineMobject(raw(this).copy(), this.#s) as this;
    c.takeSettings(this);
    if (this.#labels != null) c.#labels = c.submobjects.at(-1);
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
    return this[POINTS_NOW]()(number);
  }
  /** `numberToPoint` for many numbers: it reads the ends of the line one time, now. After the line
   * moved, call it again. */
  [POINTS_NOW](): (number: number) => Point {
    const [min, max] = this.#s.xRange;
    const [start, end] = this.getStartAndEnd();
    return (number) => engine().numberLineNumberToPoint(start, end, this.#s.scaling.inverseFunction(number), min, max);
  }
  /** True when `number` has a point on the line: it is finite, and so is its place in the scaling. */
  [HAS_POINT](number: number): boolean {
    return Number.isFinite(this.#s.scaling.inverseFunction(number));
  }
  n2p(number: number): Point {
    return this.numberToPoint(number);
  }
  /** The number at `point`, projected on the line (Manim `point_to_number`). */
  pointToNumber(point: Point): number {
    return this[NUMBERS_NOW]()(point);
  }
  /** `pointToNumber` for many points, as `POINTS_NOW`. */
  [NUMBERS_NOW](): (point: Point) => number {
    const [min, max] = this.#s.xRange;
    const [start, end] = this.getStartAndEnd();
    return (point) => this.#s.scaling.function(engine().numberLinePointToNumber(start, end, point, min, max));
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
  /** The tip at the end, or undefined (Manim `tip`). */
  get tip(): Mobject | undefined | null {
    return this.hasTip() ? this.getTip() : undefined;
  }
  /** The labels of `addLabels`, or undefined. */
  get labels(): Mobject | undefined | null {
    return this.#labels;
  }
  /** Part `i` of the submobjects that are not tips. */
  #child(i: number): Mobject {
    const tips = this.getTips().submobjects;
    const parts = this.submobjects.filter((p) => !tips.includes(p));
    return parts[i] ?? wrong("NumberLine", "the number line has lost its parts");
  }
  /** The values of the ticks (Manim `get_tick_range`), through the scale. */
  getTickRange(): number[] {
    const [xMin, x, step] = this.#s.xRange;
    const xMax = this.#s.includeTip ? x : x + 1e-6;
    let range: number[];
    if ((xMin < xMax && xMax < 0) || (xMax > xMin && xMin > 0))
      range = arange("NumberLine", "xRange", xMin, xMax, step);
    else {
      const start = this.#s.excludeOriginTick ? step : 0;
      const low = arange("NumberLine", "xRange", start, Math.abs(xMin) + 1e-6, step).map((v) => -v);
      const high = arange("NumberLine", "xRange", start, xMax, step);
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
    opts: DecimalNumberOptions & {
      direction?: Point | null | undefined;
      buff?: number | null | undefined;
      labelConstructor?: LabelConstructor | null | undefined;
    } = {},
  ): DecimalNumberMobject {
    const { direction: directionValue, buff: buffValue, labelConstructor: _, ...config } = opts;
    const direction = directionValue ?? this.#s.labelDirection;
    const buff = buffValue ?? this.#s.lineToNumberBuff;
    if (!this.#s.placesGiven && config.numDecimalPlaces == null)
      checkPlaces(x, this.#s.numberConfig.numDecimalPlaces ?? 0);
    const number = DecimalNumber(x, { fontSize: this.#s.fontSize, ...this.#s.numberConfig, ...config });
    number.nextTo(this.numberToPoint(x), direction, { buff });
    if (x < 0 && this.#s.labelDirection[0] === 0) number.shift(mul(LEFT, (number.submobjects[0]?.width ?? 0) / 2));
    return number;
  }
  /** A number at each value, or at each tick by default (Manim `get_number_mobjects`). */
  getNumberMobjects(
    ...numbers: (
      | number
      | (DecimalNumberOptions & { direction?: Point | null | undefined; buff?: number | null | undefined })
    )[]
  ): Mobject {
    const values = numbers.filter((n): n is number => typeof n === "number");
    const opts = numbers.find((n) => typeof n === "object") ?? {};
    const shown = values.length > 0 ? values : this[DEFAULT_NUMBERS]();
    return VGroup(shown.map((n) => this.getNumberMobject(n, opts)));
  }
  /** The values of the numbers that the line has by default. */
  [DEFAULT_NUMBERS](): number[] {
    return (this.#s.numbersToInclude ?? this.getTickRange()).filter((x) => !this.#s.numbersToExclude.includes(x));
  }
  /** The numbers at the ticks (Manim `get_labels`). */
  getLabels(): Mobject {
    return this.getNumberMobjects();
  }
  /** Draws a number at each value, or at each tick by default (Manim `add_numbers`). */
  addNumbers(
    xValues?: readonly number[] | null | undefined,
    opts: DecimalNumberOptions & {
      excluding?: readonly number[] | null | undefined;
      labelConstructor?: LabelConstructor | null | undefined;
    } = {},
  ): this {
    const { excluding: excludingValue, ...rest } = opts;
    const excluding = excludingValue ?? this.#s.numbersToExclude;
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
    opts: {
      direction?: Point | null | undefined;
      buff?: number | null | undefined;
      fontSize?: number | null | undefined;
      labelConstructor?: LabelConstructor | null | undefined;
    } = {},
  ): this {
    const {
      direction: directionValue,
      buff: buffValue,
      fontSize: fontSizeValue,
      labelConstructor: labelConstructorValue,
    } = opts;
    const direction = directionValue ?? this.#s.labelDirection;
    const buff = buffValue ?? this.#s.lineToNumberBuff;
    const fontSize = fontSizeValue ?? this.#s.fontSize;
    const labelConstructor = labelConstructorValue ?? this.#s.labelConstructor;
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
    if (this.#labels != null) this.remove(this.#labels);
    this.#labels = labels;
    this.add(labels);
    return this;
  }
}

/** A label of text, a number or a mobject, made with the label constructor of `axis` (Manim's
 * private `_create_label_tex`). */
function createLabelTex(axis: NumberLineMobject, label: string | number | Mobject): Mobject {
  return label instanceof Mobject ? label : axis.labelConstructor(String(label), {});
}

/** A number line as a type: what NumberLine returns. */
export type NumberLine = NumberLineMobject;

/** A number line (Manim `NumberLine`): `NumberLine({ xRange: [0, 10, 2], length: 8, includeNumbers: true })`. */
export function NumberLine(opts: NumberLineOptions = {}): NumberLineMobject {
  return numberLine(opts, placesOf(fullRange(opts.xRange ?? [-7, 7, 1])[2]));
}

/** A number line whose labels have `defaultPlaces` decimal places when the author gives none. */
function numberLine(opts: NumberLineOptions, defaultPlaces: number): NumberLineMobject {
  const xRange = fullRange(opts.xRange ?? [-7, 7, 1]);
  const scaling = opts.scaling ?? LinearBase();
  const numberConfig = opts.decimalNumberConfig ?? {};
  const places = numberConfig.numDecimalPlaces ?? defaultPlaces;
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
    placesGiven: numberConfig.numDecimalPlaces != null,
    numbersToExclude: opts.numbersToExclude ?? [],
    numbersToInclude: opts.numbersToInclude,
    scaling,
    labelConstructor: opts.labelConstructor ?? defaultLabel,
  };
  const handle = engine().numberLine({
    xRange,
    ...(opts.length == null ? {} : { length: opts.length }),
    unitSize: opts.unitSize,
    includeTicks: opts.includeTicks,
    tickSize: opts.tickSize,
    ...(opts.numbersWithElongatedTicks == null
      ? {}
      : { numbersWithElongatedTicks: Float64Array.from(opts.numbersWithElongatedTicks) }),
    longerTickMultiple: opts.longerTickMultiple,
    excludeOriginTick: opts.excludeOriginTick,
    rotation: opts.rotation,
    strokeWidth: opts.strokeWidth,
    color: opts.color,
    includeTip: opts.includeTip,
    tipWidth: opts.tipWidth,
    tipHeight: opts.tipHeight,
    includeNumbers: includeNumbers && plain,
    numbers: numberSettings(
      "NumberLine",
      {
        ...numberConfig,
        fontSize: numberConfig.fontSize ?? settings.fontSize,
        color: numberConfig.color ?? opts.color,
      },
      places,
    ),
    labelDirection: opts.labelDirection,
    lineToNumberBuff: opts.lineToNumberBuff,
    ...(opts.numbersToExclude == null ? {} : { numbersToExclude: Float64Array.from(opts.numbersToExclude) }),
    ...(opts.numbersToInclude == null ? {} : { numbersToInclude: Float64Array.from(opts.numbersToInclude) }),
  });
  const line = new NumberLineMobject(handle, settings);
  // The engine's tip is the first child: the end tip, as Manim's `add_tip` makes it.
  const engineTip = settings.includeTip ? raw(line).children()[0] : undefined;
  if (engineTip != null) line.assignTipAttr(new ArrowTipMobject(engineTip), false);
  if (opts.tipShape != null && settings.includeTip) {
    const [start, end, angle] = [line.getStart(), line.getEnd(), line.getAngle()];
    const old = line.tip;
    if (old != null) line.remove(old);
    const tip = opts.tipShape({ length: opts.tipHeight ?? 0.35, width: opts.tipWidth ?? 0.35 });
    tip.setColor(opts.color ?? ink()).setStroke(opts.color ?? ink(), { width: opts.strokeWidth ?? 2 });
    tip.rotate(angle - tip.tipAngle).shift(sub(end, tip.tipPoint));
    // As Manim's add_tip: the line stops at the base of the tip, which is the first child.
    const ps = line.getPoints();
    const k = norm(sub(tip.base, start)) / norm(sub(ps.at(-1) ?? end, start));
    line.setPoints(ps.map((p) => add(start, mul(sub(p, start), k))));
    line.insert(0, tip);
    line.assignTipAttr(tip, false);
  }
  if (!settings.placesGiven && (opts.numbersToInclude != null || (includeNumbers && plain))) {
    for (const x of line[DEFAULT_NUMBERS]()) checkPlaces(x, places);
  }
  for (const number of line.numbers.submobjects) numberStyle(number, numberConfig);
  if (includeNumbers && !plain) {
    if (scaling.customLabels && scaling.getCustomLabels != null) {
      const ticks = line.getTickRange();
      const labels = scaling.getCustomLabels(ticks, places);
      line.addLabels(new Map(ticks.map((t, i) => [t, labels[i] ?? String(t)])));
    } else line.addNumbers(opts.numbersToInclude);
  }
  return line;
}

/** The interval from 0 to 1 (Manim `UnitInterval`): ticks every 0.1, 10 units long. */
export function UnitInterval(opts: NumberLineOptions = {}): NumberLineMobject {
  const { unitSize: unitSizeValue, numbersWithElongatedTicks: numbersWithElongatedTicksValue, ...rest } = opts;
  const unitSize = unitSizeValue ?? 10;
  const numbersWithElongatedTicks = numbersWithElongatedTicksValue ?? [0, 1];
  return numberLine({ xRange: [0, 1, 0.1], unitSize, numbersWithElongatedTicks, ...rest }, 1);
}

// --- coordinate systems ----------------------------------------------------------------------

/** Manim's `_origin_shift`: the number of an axis that is at the origin of the axes. */
function originShift(r: readonly [number, number, number]): number {
  return r[0] > 0 ? r[0] : r[1] < 0 ? r[1] : 0;
}

/** A function of x that `plot` drew (Manim `ParametricFunction` with `underlying_function`). */
export class PlotMobject extends Mobject {
  /** The function (Manim `underlying_function`). */
  readonly underlyingFunction: (x: number) => number;
  /** The point of the curve at `t` (Manim `function`). */
  readonly function: (t: number) => Point;
  /** `function` for many `t`, with the axes as they are now (`POINTS_NOW` of `NumberLine`). */
  readonly [POINTS_NOW]: () => (t: number) => Point;
  readonly tMin: number;
  readonly tMax: number;

  constructor(
    handle: MobjectHandle,
    f: (x: number) => number,
    pointsNow: () => (t: number) => Point,
    range: readonly [number, number],
  ) {
    super(handle);
    this.underlyingFunction = f;
    this[POINTS_NOW] = pointsNow;
    this.function = (t) => pointsNow()(t);
    this.tMin = range[0];
    this.tMax = range[1];
  }
  override copy(): PlotMobject {
    return new PlotMobject(raw(this).copy(), this.underlyingFunction, this[POINTS_NOW], [this.tMin, this.tMax]);
  }
}

/** The coordinates `at(t)` at `t` from `range[0]` to `range[1]` every `range[2]`, those that have a point on `axes`:
 * a function has no value at some places, as `1 / x` at 0. */
function sampled(
  axes: CoordinateSystem,
  at: (t: number) => readonly [number, number],
  range: readonly [number, number, number],
): (readonly [number, number])[] {
  const ts = [...arange("plot", "xRange", range[0], range[1], range[2]), range[1]];
  return ts.map(at).filter(([x, y]) => axes[HAS_POINT](x, y));
}

/** A smooth curve on `axes` through the coordinates of `sampled`. */
function curveThrough(
  axes: CoordinateSystem,
  at: (t: number) => readonly [number, number],
  range: readonly [number, number, number],
): Mobject {
  const point = axes[POINTS_NOW]();
  const samples = sampled(axes, at, range).map(([x, y]) => point(x, y));
  if (samples.length < 2) return wrong("plot", "the function has fewer than two finite points in the range");
  return polyline(samples).setPointsSmoothly(samples);
}

/** The options of CoordinateSystem (Manim's keyword arguments). */
export interface CoordinateSystemOptions {
  xRange?: Range | null | undefined;
  yRange?: Range | null | undefined;
  xLength?: number | undefined | null;
  yLength?: number | undefined | null;
}

/** The common part of Axes and the planes: Manim's `CoordinateSystem`. */
export abstract class CoordinateSystem extends Mobject {
  readonly xRange: readonly [number, number, number];
  readonly yRange: readonly [number, number, number];
  readonly xLength: number | undefined | null;
  readonly yLength: number | undefined | null;
  /** The labels of `addCoordinates` (Manim `coordinate_labels`). */
  coordinateLabels: Mobject | undefined | null;

  constructor(handle: MobjectHandle, opts: CoordinateSystemOptions) {
    super(handle);
    this.xRange = fullRange(opts.xRange ?? [-7, 7, 1]);
    this.yRange = fullRange(opts.yRange ?? [-4, 4, 1]);
    this.xLength = opts.xLength;
    this.yLength = opts.yLength;
  }
  /** `coordsToPoint` for many coordinates, with the axes as they are now (`POINTS_NOW` of `NumberLine`). */
  abstract [POINTS_NOW](): (x: number, y: number) => Point;
  /** True when the coordinates have a point (`HAS_POINT`). */
  abstract [HAS_POINT](x: number, y: number): boolean;
  /** The point of the coordinates `(x, y)` (Manim `coords_to_point`). */
  coordsToPoint(x: number, y: number): Point {
    return this[POINTS_NOW]()(x, y);
  }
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
    const mobject = createLabelTex(this.getXAxis(), label);
    mobject.nextTo(axis.getEdgeCenter(edge), direction, { buff });
    return mobject.shiftOntoScreen({ buff: MED_SMALL_BUFF });
  }
  /** A label at the right end of the x axis (Manim `get_x_axis_label`): a string is a `MathTex`. */
  getXAxisLabel(
    label: string | number | Mobject,
    opts: {
      edge?: Point | null | undefined;
      direction?: Point | null | undefined;
      buff?: number | null | undefined;
    } = {},
  ): Mobject {
    return this.#axisLabel(label, this.getXAxis(), opts.edge ?? UR, opts.direction ?? UR, opts.buff ?? SMALL_BUFF);
  }
  /** A label at the top of the y axis (Manim `get_y_axis_label`). */
  getYAxisLabel(
    label: string | number | Mobject,
    opts: {
      edge?: Point | null | undefined;
      direction?: Point | null | undefined;
      buff?: number | null | undefined;
    } = {},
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
    ...axesNumbers: (readonly number[] | Readonly<Record<number, string | number | Mobject>> | undefined | null)[]
  ): this {
    const labels = VGroup();
    const axes = this.getAxes().submobjects.filter((a): a is NumberLineMobject => a instanceof NumberLineMobject);
    axes.forEach((axis, i) => {
      const values = axesNumbers[i];
      if (isLabelDict(values)) {
        axis.addLabels(values);
        if (axis.labels != null) labels.add(axis.labels);
      } else if (values == null && axis.scaling.customLabels && axis.scaling.getCustomLabels != null) {
        const ticks = axis.getTickRange();
        const custom = axis.scaling.getCustomLabels(ticks);
        axis.addLabels(new Map(ticks.map((t, k) => [t, custom[k] ?? String(t)])));
        if (axis.labels != null) labels.add(axis.labels);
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
      lineFunc?: ((start: Point, end: Point, style: StyleOptions) => Mobject) | null | undefined;
      lineConfig?: StyleOptions | null | undefined;
      color?: Color | null | undefined;
      strokeWidth?: number | null | undefined;
    } = {},
  ): Mobject {
    const {
      lineFunc: lineFuncValue,
      lineConfig: lineConfigValue,
      color: colorValue,
      strokeWidth: strokeWidthValue,
    } = opts;
    const lineFunc = lineFuncValue ?? ((a, b, style) => DashedLine(a, b, style));
    const lineConfig = lineConfigValue ?? {};
    const color = colorValue ?? ink();
    const strokeWidth = strokeWidthValue ?? 2;
    const axis = this.getAxis(index);
    const start = engine().axisToPoint(axis.getStart(), axis.getEnd(), point);
    return lineFunc(start, point, { ...lineConfig, color, strokeWidth });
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
      xRange?: Range | null | undefined;
      /** No effect on the picture, as in Manim. */
      useVectorized?: boolean | null | undefined;
      /** Colours along the graph by value: a list of colours spread over the range of the axis
       * `colorscaleAxis`, or a list of `[color, pivot]`. */
      colorscale?: readonly (ParsableManimColor | readonly [ParsableManimColor, number])[] | null | undefined;
      /** The axis of `colorscale`: 0 is x, 1 is y (the default). */
      colorscaleAxis?: number | null | undefined;
    } = {},
  ): PlotMobject {
    const { xRange: r, useVectorized: _, colorscale, colorscaleAxis: colorscaleAxisValue, ...style } = opts;
    const colorscaleAxis = colorscaleAxisValue ?? 1;
    const t: [number, number, number] = [...this.xRange];
    if (r != null) {
      t[0] = r[0];
      t[1] = r[1];
      if (r[2] != null) t[2] = r[2];
    }
    if (r == null || r.length < 3) t[2] /= 10;
    const pointsNow = (): ((x: number) => Point) => {
      const point = this[POINTS_NOW]();
      return (x) => point(x, fn(x));
    };
    const curve = styled(
      curveThrough(this, (x) => [x, fn(x)], t),
      style,
    );
    const graph = new PlotMobject(raw(curve), fn, pointsNow, [t[0], t[1]]);
    if (colorscale != null && colorscale.length > 0) this.#colorscale(graph, colorscale, colorscaleAxis, t);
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
    const values = sampled(this, (x) => [x, graph.underlyingFunction(x)], t).map(([x, y]) => (axis === 0 ? x : y));
    engine().colorScaleGraph(
      raw(graph),
      colors.map((c) => (typeof c === "string" && /^(#|0x)/i.test(c) ? c : ManimColor(c).toHex(true))),
      pivoted == null ? undefined : Float64Array.from(pivoted, (p) => p[1]),
      [range[0], range[1]],
      Float64Array.from(values),
      values.at(-1) ?? 0,
    );
  }
  /** The curve where `func(x, y)` is 0 (Manim `plot_implicit_curve`): an `ImplicitFunction` over
   * the ranges of the axes, with the same `minDepth` (5) and `maxQuads` (1500). */
  plotImplicitCurve(
    func: (x: number, y: number) => number,
    opts: StyleOptions & { minDepth?: number | null | undefined; maxQuads?: number | null | undefined } = {},
  ): Mobject {
    const [x0, x1] = this.xRange;
    const [y0, y1] = this.yRange;
    const point = this[POINTS_NOW]();
    return ImplicitFunction(func, { ...opts, xRange: [x0, x1], yRange: [y0, y1] }).applyFunction(([x, y]) =>
      point(x, y),
    );
  }
  /** The curve of `function(t)` = `[x, y]` in coordinates (Manim `plot_parametric_curve`). */
  plotParametricCurve(
    fn: (t: number) => readonly [number, number],
    opts: StyleOptions & {
      tRange?: Range | null | undefined;
      /** No effect on the picture, as in Manim. */
      useVectorized?: boolean | null | undefined;
    } = {},
  ): Mobject {
    const { tRange: tRangeValue, useVectorized: _, ...style } = opts;
    const tRange = tRangeValue ?? [0, 1, 0.01];
    return styled(curveThrough(this, fn, fullRange(tRange)), style);
  }
  /** The curve of `rFunc(theta)` in polar coordinates (Manim `plot_polar_graph`). */
  plotPolarGraph(
    rFunc: (theta: number) => number,
    opts: StyleOptions & { thetaRange?: Range | null | undefined } = {},
  ): Mobject {
    const { thetaRange: thetaRangeValue, ...style } = opts;
    const thetaRange = thetaRangeValue ?? [0, TAU, 0.01];
    const range = fullRange(thetaRange);
    if (thetaRange.length < 3) range[2] = 0.01;
    const polar = (radius: number, azimuth: number): [number, number] => [
      radius * Math.cos(azimuth),
      radius * Math.sin(azimuth),
    ];
    return styled(
      curveThrough(this, (th) => polar(rFunc(th), th), range),
      style,
    );
  }
  /** The point of `graph` at `x` (Manim `input_to_graph_point`). */
  inputToGraphPoint(x: number, graph: Mobject): Point {
    return this.#graphPointsNow(graph)(x);
  }
  /** `inputToGraphPoint` for many `x`, with the axes as they are now (`POINTS_NOW` of `NumberLine`). */
  #graphPointsNow(graph: Mobject): (x: number) => Point {
    if (graph instanceof PlotMobject) return graph[POINTS_NOW]();
    const number = this.getXAxis()[NUMBERS_NOW]();
    const alphaX = register(([alpha]: Point): Point => [number(graph.pointFromProportion(alpha)), 0]);
    const pointX = register((p: Point): Point => [number(p), 0]);
    return (x) => engine().inputToGraphPoint(x, raw(graph), alphaX, pointX);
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
      xVal?: number | null | undefined;
      direction?: Point | null | undefined;
      buff?: number | null | undefined;
      color?: Color | null | undefined;
      dot?: boolean | null | undefined;
      dotConfig?: (StyleOptions & { radius?: number | null | undefined }) | null | undefined;
    } = {},
  ): Mobject {
    const {
      xVal,
      direction: directionValue,
      buff: buffValue,
      color: colorValue,
      dot: dotValue,
      dotConfig: dotConfigValue,
    } = opts;
    const direction = directionValue ?? RIGHT;
    const buff = buffValue ?? MED_SMALL_BUFF;
    const color = colorValue ?? graph.getStrokeColor();
    const dot = dotValue ?? false;
    const dotConfig = dotConfigValue ?? {};
    const labelMob = createLabelTex(this.getXAxis(), label).setColor(color);
    let point: Point;
    if (xVal == null) {
      const graphPoint = this.#graphPointsNow(graph);
      point = graphPoint(this.xRange[0]);
      for (let k = 0; k < 100; k++) {
        const x = this.xRange[1] + ((this.xRange[0] - this.xRange[1]) * k) / 99;
        const p = graphPoint(x);
        if (p[1] < FRAME_HEIGHT / 2) {
          point = p;
          break;
        }
      }
    } else point = this.inputToGraphPoint(xVal, graph);
    labelMob.nextTo(point, direction, { buff });
    labelMob.shiftOntoScreen({ buff: MED_SMALL_BUFF });
    if (dot) labelMob.add(Dot(point, dotConfig));
    return labelMob;
  }
  /** Rectangles under `graph` from `xRange` every `dx` (Manim `get_riemann_rectangles`). */
  getRiemannRectangles(
    graph: PlotMobject,
    opts: {
      xRange?: Range | null | undefined;
      dx?: number | null | undefined;
      inputSampleType?: "left" | "right" | "center" | null | undefined;
      strokeWidth?: number | null | undefined;
      strokeColor?: Color | null | undefined;
      fillOpacity?: number | null | undefined;
      color?: Color | readonly Color[] | null | undefined;
      showSignedArea?: boolean | null | undefined;
      boundedGraph?: PlotMobject | null | undefined;
      blend?: boolean | null | undefined;
      widthScaleFactor?: number | null | undefined;
    } = {},
  ): Mobject {
    const {
      dx,
      inputSampleType,
      strokeWidth,
      strokeColor,
      fillOpacity,
      color,
      showSignedArea: showSignedAreaValue,
      boundedGraph,
      blend,
      widthScaleFactor,
    } = opts;
    const showSignedArea = showSignedAreaValue ?? true;
    const range =
      opts.xRange ??
      (boundedGraph == null
        ? [graph.tMin, graph.tMax]
        : [Math.max(graph.tMin, boundedGraph.tMin), Math.min(graph.tMax, boundedGraph.tMax)]);
    const { lefts, samples, rights } = engine().riemannSamplePositions(
      [range[0], range[1]],
      dx,
      inputSampleType == null
        ? undefined
        : oneOf("getRiemannRectangles", "inputSampleType", inputSampleType, ["left", "right", "center"]),
      widthScaleFactor,
    );
    const leftEdges = Array.from(lefts);
    const graphPoint = this.#graphPointsNow(graph);
    const graphPoints = Array.from(samples, (x) => graphPoint(x));
    const rightEdges = Array.from(rights);
    const ys =
      boundedGraph == null
        ? leftEdges.map(() => originShift(this.yRange))
        : leftEdges.map((x) => boundedGraph.underlyingFunction(x));
    const point = this[POINTS_NOW]();
    const height = this.getYAxis()[NUMBERS_NOW]();
    const baseLefts = leftEdges.map((x, i) => point(x, ys[i] ?? 0));
    const baseRights = rightEdges.map((x, i) => point(x, ys[i] ?? 0));
    const rects = graphPoints.map((top, i) => ({
      left: baseLefts[i] ?? ORIGIN,
      right: baseRights[i] ?? ORIGIN,
      graph: top,
      invert: showSignedArea && height(top) < (ys[i] ?? 0),
    }));
    const palette = color == null ? undefined : typeof color === "string" ? [color] : [...color];
    return wrap(engine().riemannRectangles(rects, palette, strokeColor, strokeWidth, fillOpacity, blend));
  }
  /** The area between `graph` and the x axis, or `boundedGraph` (Manim `get_area`). A list of
   * colours fills with the first. */
  getArea(
    graph: PlotMobject,
    opts: StyleOptions & {
      xRange?: readonly [number, number] | null | undefined;
      color?: Color | readonly Color[] | null | undefined;
      opacity?: number | null | undefined;
      boundedGraph?: PlotMobject | null | undefined;
    } = {},
  ): Mobject {
    const { xRange, color: colorValue, opacity: opacityValue, boundedGraph, ...style } = opts;
    const color = colorValue ?? [BLUE, GREEN];
    const opacity = opacityValue ?? 0.3;
    let [a, b] = xRange ?? [graph.tMin, graph.tMax];
    if (boundedGraph != null) {
      if (boundedGraph.tMin > b || boundedGraph.tMax < a)
        wrong("getArea", "the ranges of the two graphs do not overlap");
      a = Math.max(a, boundedGraph.tMin);
      b = Math.min(b, boundedGraph.tMax);
    }
    const number = this.getXAxis()[NUMBERS_NOW]();
    const inside = (g: PlotMobject): Point[] => [
      g.function(a),
      ...g.getPoints().filter((p) => {
        const x = number(p);
        return a <= x && x <= b;
      }),
      g.function(b),
    ];
    const points =
      boundedGraph == null
        ? [this.c2p(a, 0), ...inside(graph), this.c2p(b, 0)]
        : [...inside(graph), ...inside(boundedGraph).toReversed()];
    const area = Polygon(points, style).setOpacity(opacity);
    const first = typeof color === "string" ? color : (color[0] ?? BLUE);
    return area.setColor(first).setFill(first, { opacity }).setStroke(first, { opacity });
  }
  /** The angle of the tangent of `graph` at `x`, in coordinates (Manim `angle_of_tangent`). */
  angleOfTangent(x: number, graph: PlotMobject, dx?: number | null | undefined): number {
    const step = dx ?? 1e-8;
    const [x0, y0] = this.inputToGraphCoords(x, graph);
    const [x1, y1] = this.inputToGraphCoords(x + step, graph);
    return Math.atan2(y1 - y0, x1 - x0);
  }
  /** The slope of the tangent of `graph` at `x` (Manim `slope_of_tangent`). */
  slopeOfTangent(x: number, graph: PlotMobject, opts: { dx?: number | null | undefined } = {}): number {
    return Math.tan(this.angleOfTangent(x, graph, opts.dx));
  }
  /** The graph of the derivative of `graph` (Manim `plot_derivative_graph`). */
  plotDerivativeGraph(
    graph: PlotMobject,
    opts: StyleOptions & { xRange?: Range | null | undefined } = {},
  ): PlotMobject {
    const { color: colorValue, ...rest } = opts;
    const color = colorValue ?? GREEN;
    return this.plot((x) => this.slopeOfTangent(x, graph), { color, ...rest });
  }
  /** The graph of an antiderivative of `graph` through `yIntercept` at 0 (Manim
   * `plot_antiderivative_graph`), with the trapezoid rule on `samples` points. */
  plotAntiderivativeGraph(
    graph: PlotMobject,
    opts: StyleOptions & {
      yIntercept?: number | null | undefined;
      samples?: number | null | undefined;
      /** No effect on the picture, as in Manim. */
      useVectorized?: boolean | null | undefined;
      xRange?: Range | null | undefined;
    } = {},
  ): PlotMobject {
    const { yIntercept, samples, useVectorized: _, ...rest } = opts;
    const f = graph.underlyingFunction;
    const antiderivative = (x: number): number =>
      // `plot` leaves out a sample that is not a finite number.
      engine().plotAntiderivative(
        x,
        yIntercept,
        samples,
        register(([t]: Point): Point => [f(t), 0]),
      ) ?? Number.NaN;
    return this.plot(antiderivative, rest);
  }
  /** The lines of a secant from `x` to `x + dx` (Manim `get_secant_slope_group`): `dxLine`,
   * `dfLine`, the labels and the secant line. */
  getSecantSlopeGroup(
    x: number,
    graph: Mobject,
    opts: {
      dx?: number | null | undefined;
      dxLineColor?: Color | null | undefined;
      dyLineColor?: Color | null | undefined;
      dxLabel?: string | number | null | undefined;
      dyLabel?: string | number | null | undefined;
      includeSecantLine?: boolean | null | undefined;
      secantLineColor?: Color | null | undefined;
      secantLineLength?: number | null | undefined;
    } = {},
  ): Mobject {
    const {
      dx: dxValue,
      dxLineColor,
      dyLineColor: dyLineColorValue,
      dxLabel,
      dyLabel,
      includeSecantLine,
      secantLineColor,
      secantLineLength,
    } = opts;
    const dx = dxValue ?? (this.xRange[1] - this.xRange[0]) / 10;
    const dyLineColor = dyLineColorValue ?? graph.getStrokeColor();
    const p1 = this.inputToGraphPoint(x, graph);
    const p2 = this.inputToGraphPoint(x + dx, graph);
    const dxMob = dxLabel == null ? undefined : createLabelTex(this.getXAxis(), dxLabel);
    const dyMob = dyLabel == null ? undefined : createLabelTex(this.getXAxis(), dyLabel);
    return wrap(
      engine().secantSlopeGroup(
        p1,
        p2,
        dx,
        dxMob == null ? undefined : raw(dxMob),
        dyMob == null ? undefined : raw(dyMob),
        { dxLineColor, dyLineColor, includeSecantLine, secantLineColor, secantLineLength },
      ),
    );
  }
  /** `numLines` vertical lines from the x axis to `graph` (Manim `get_vertical_lines_to_graph`). */
  getVerticalLinesToGraph(
    graph: Mobject,
    opts: Parameters<CoordinateSystem["getLineFromAxisToPoint"]>[2] & {
      xRange?: Range | null | undefined;
      numLines?: number | null | undefined;
    } = {},
  ): Mobject {
    const { xRange: xRangeValue, numLines: numLinesValue, ...rest } = opts;
    const xRange = xRangeValue ?? this.xRange;
    const numLines = numLinesValue ?? 20;
    const xs = engine().evenlySpaced(xRange[0], xRange[1], numLines);
    const graphPoint = this.#graphPointsNow(graph);
    return VGroup(Array.from(xs, (x) => this.getVerticalLine(graphPoint(x), rest)));
  }
  /** A triangle under `xVal` on the x axis, a label and a vertical line to `graph` (Manim
   * `get_T_label`). */
  getTLabel(
    xVal: number,
    graph: Mobject,
    opts: {
      label?: string | number | Mobject | null | undefined;
      labelColor?: Color | null | undefined;
      triangleSize?: number | null | undefined;
      triangleColor?: Color | null | undefined;
      lineFunc?: ((start: Point, end: Point, style: StyleOptions) => Mobject) | null | undefined;
      lineColor?: Color | null | undefined;
    } = {},
  ): Mobject {
    const {
      label,
      labelColor,
      triangleSize: triangleSizeValue,
      triangleColor: triangleColorValue,
      lineFunc: lineFuncValue,
      lineColor: lineColorValue,
    } = opts;
    const triangleSize = triangleSizeValue ?? MED_SMALL_BUFF;
    const triangleColor = triangleColorValue ?? ink();
    const lineFunc = lineFuncValue ?? ((a, b, s) => Line(a, b, s));
    const lineColor = lineColorValue ?? PURE_YELLOW;
    const triangle = Triangle({ strokeWidth: 0 }).setFill(triangleColor, { opacity: 1 });
    triangle.height = triangleSize;
    triangle.moveTo(this.coordsToPoint(xVal, 0), { alignedEdge: UP });
    const group = VGroup();
    if (label != null) {
      const t = createLabelTex(this.getXAxis(), label);
      if (labelColor != null) t.setColor(labelColor);
      group.add(t.nextTo(triangle, DOWN));
    }
    group.add(triangle, this.getVerticalLine(this.i2gp(xVal, graph), { color: lineColor, lineFunc }));
    return group;
  }
}

function isLabelDict(
  v: readonly number[] | Readonly<Record<number, string | number | Mobject>> | undefined | null,
): v is Readonly<Record<number, string | number | Mobject>> {
  return v != null && !Array.isArray(v);
}

/** The options of Axes (Manim's keyword arguments). */
export interface AxesOptions {
  /** The default is `[-7, 7, 1]`. */
  xRange?: Range | null | undefined;
  /** The default is `[-4, 4, 1]`. */
  yRange?: Range | null | undefined;
  /** The default is 12. */
  xLength?: number | null | undefined;
  /** The default is 6. */
  yLength?: number | null | undefined;
  /** NumberLine options for both axes. */
  axisConfig?: NumberLineOptions | null | undefined;
  xAxisConfig?: NumberLineOptions | null | undefined;
  yAxisConfig?: NumberLineOptions | null | undefined;
  /** A tip at the end of each axis (default true). No effect on a plane, as in Manim: there,
   * `axisConfig: { includeTip: true }` adds the tips. */
  tips?: boolean | null | undefined;
}

/** The two axes of `opts`, with their origins at the frame origin. */
function axesOf(
  opts: AxesOptions,
  lengths: [number | undefined | null, number | undefined | null],
): [NumberLineMobject, NumberLineMobject] {
  const xRange = fullRange(opts.xRange ?? [-7, 7, 1]);
  const yRange = fullRange(opts.yRange ?? [-4, 4, 1]);
  const common: NumberLineOptions = { includeTip: opts.tips ?? true, numbersToExclude: [0], ...opts.axisConfig };
  const axis = (
    range: [number, number, number],
    own: NumberLineOptions,
    length: number | undefined | null,
  ): NumberLineMobject => {
    const line = NumberLine({
      ...common,
      ...own,
      xRange: range,
      ...(length == null ? {} : { length }),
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

  constructor(handle: MobjectHandle, axes: [NumberLineMobject, NumberLineMobject], opts: CoordinateSystemOptions) {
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
  override [POINTS_NOW](): (x: number, y: number) => Point {
    const [xPoint, yPoint] = [this.xAxis[POINTS_NOW](), this.yAxis[POINTS_NOW]()];
    const origin = xPoint(this.xAxis.scaling.function(originShift(this.xRange)));
    return (x, y) => add(xPoint(x), sub(yPoint(y), origin));
  }
  override [HAS_POINT](x: number, y: number): boolean {
    return this.xAxis[HAS_POINT](x) && this.yAxis[HAS_POINT](y);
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
      lineColor?: Color | null | undefined;
      addVertexDots?: boolean | null | undefined;
      vertexDotRadius?: number | null | undefined;
      vertexDotStyle?: StyleOptions | null | undefined;
    } = {},
  ): VDictMobject {
    const {
      lineColor: lineColorValue,
      addVertexDots: addVertexDotsValue,
      vertexDotRadius: vertexDotRadiusValue,
      vertexDotStyle: vertexDotStyleValue,
      ...style
    } = opts;
    const lineColor = lineColorValue ?? PURE_YELLOW;
    const addVertexDots = addVertexDotsValue ?? true;
    const vertexDotRadius = vertexDotRadiusValue ?? 0.08;
    const vertexDotStyle = vertexDotStyleValue ?? {};
    if (xValues.length !== yValues.length) wrong("plotLineGraph", "xValues and yValues must have the same length");
    const point = this[POINTS_NOW]();
    const vertices = xValues.map((x, i) => point(x, yValues[i] ?? 0));
    const graph = styled(polyline(vertices).setColor(lineColor), style);
    const result = VDict([["line_graph", graph]]);
    if (addVertexDots)
      result.set("vertex_dots", VGroup(vertices.map((p) => Dot(p, { radius: vertexDotRadius, ...vertexDotStyle }))));
    return result;
  }
}

/** The axes of a copy: the two NumberLine children of `handle`, in the places of `of`'s axes. */
function copiedAxes(of: AxesMobject, handle: MobjectHandle): [NumberLineMobject, NumberLineMobject] {
  const children = handle.children();
  const at = (axis: NumberLineMobject): NumberLineMobject => {
    const i = of.submobjects.indexOf(axis);
    const h = children[i];
    if (h == null) return wrong("Axes", "the axes have lost an axis");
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
    new AxesMobject(engine().vGroup(axes.map(raw)), axes, { ...opts, xLength: lengths[0], yLength: lengths[1] }),
  );
}

// --- planes --------------------------------------------------------------------------------

/** A line style: the stroke options. */
export interface LineStyle {
  strokeColor?: Color | null | undefined;
  strokeWidth?: number | null | undefined;
  strokeOpacity?: number | null | undefined;
}

function lineStyle(mob: Mobject, s: LineStyle): void {
  mob.setStroke(s.strokeColor, {
    ...(s.strokeWidth == null ? {} : { width: s.strokeWidth }),
    ...(s.strokeOpacity == null ? {} : { opacity: s.strokeOpacity }),
  });
}

/** The stroke options of a line style as the engine's record. */
function lineStyleRecord(s: LineStyle) {
  return {
    ...(s.strokeColor == null ? {} : { strokeColor: s.strokeColor }),
    ...(s.strokeWidth == null ? {} : { strokeWidth: s.strokeWidth }),
    ...(s.strokeOpacity == null ? {} : { strokeOpacity: s.strokeOpacity }),
  };
}

/** Manim's faded style: the numbers of the style halved. */
function halved(s: LineStyle): LineStyle {
  return {
    ...s,
    ...(s.strokeWidth == null ? {} : { strokeWidth: s.strokeWidth / 2 }),
    ...(s.strokeOpacity == null ? {} : { strokeOpacity: s.strokeOpacity / 2 }),
  };
}

/** The options of NumberPlane (Manim's keyword arguments) with those of Axes. */
export interface NumberPlaneOptions extends AxesOptions {
  /** True (the default): `applyFunction` makes the lines smooth after it maps them. */
  makeSmoothAfterApplyingFunctions?: boolean | null | undefined;
  backgroundLineStyle?: LineStyle | null | undefined;
  fadedLineStyle?: LineStyle | null | undefined;
  fadedLineRatio?: number | null | undefined;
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
  override copy(): NumberPlaneMobject {
    const handle = raw(this).copy();
    const c = new NumberPlaneMobject(handle, copiedAxes(this, handle), this);
    c.makeSmoothAfterApplyingFunctions = this.makeSmoothAfterApplyingFunctions;
    return c;
  }
  /** An arrow from the origin to the coordinates (Manim `get_vector`). With no coordinates, the
   * vector of the own path, as on every Mobject. */
  override getVector(): Point;
  override getVector(coords: readonly [number, number], opts?: Parameters<typeof Arrow>[2] | null | undefined): Mobject;
  override getVector(
    coords?: readonly [number, number] | null | undefined,
    opts: Parameters<typeof Arrow>[2] = {},
  ): Point | Mobject {
    if (coords == null) return super.getVector();
    return Arrow(this.c2p(0, 0), this.c2p(coords[0], coords[1]), { ...opts, buff: 0 });
  }
  /** Splits the curves of each part to at least `numInsertedCurves`, so that a function bends
   * the lines smoothly (Manim `prepare_for_nonlinear_transform`). */
  prepareForNonlinearTransform(numInsertedCurves = 50): this {
    return prepareForNonlinear(this, numInsertedCurves);
  }
}

function prepareForNonlinear<T extends Mobject>(mob: T, numInsertedCurves: number): T {
  for (const part of mob.getFamily()) {
    const points = part.getPoints();
    const curves = points.length / 4;
    if (curves > 0 && numInsertedCurves > curves)
      part.setPoints(engine().insertCurves([...points], numInsertedCurves - curves));
  }
  return mob;
}

/** The lines of a plane parallel to `along`, every `step` of `across` (Manim
 * `_get_lines_parallel_to_axis`): the bright lines and the faded ones. */
function parallelLines(
  along: NumberLineMobject,
  across: NumberLineMobject,
  freq: number,
  ratio: number | null | undefined,
): [Mobject[], Mobject[]] {
  const line = Line(along.getStart(), along.getEnd());
  const unit = mul(across.getUnitVector(), across.getUnitSize());
  const shifts = engine().parallelLineShifts([across.xRange[0], across.xRange[1]], freq, ratio, unit);
  const bright: Mobject[] = [];
  const faded: Mobject[] = [];
  for (const [shift, isBright] of shifts) {
    const l = line.copy().shift(shift);
    if (isBright) bright.push(l);
    else faded.push(l);
  }
  return [bright, faded];
}

/** Puts the background and faded lines behind the axes. */
function withLines(
  axes: [NumberLineMobject, NumberLineMobject],
  lines: [Mobject[], Mobject[]],
  bg: LineStyle,
  faded: LineStyle | undefined | null,
): MobjectHandle {
  const background = VGroup(lines[0]);
  const fadedLines = VGroup(lines[1]);
  lineStyle(background, bg);
  lineStyle(fadedLines, faded ?? halved(bg));
  return engine().vGroup([raw(fadedLines), raw(background), ...axes.map(raw)]);
}

/** Manim's `NumberPlane(opts)`: the frame's grid by default, blue background lines every step. */
export function NumberPlane(opts: NumberPlaneOptions = {}): NumberPlaneMobject {
  const {
    backgroundLineStyle: backgroundLineStyleValue,
    fadedLineStyle,
    fadedLineRatio,
    makeSmoothAfterApplyingFunctions: makeSmoothAfterApplyingFunctionsValue,
    ...axesOptions
  } = opts;
  const backgroundLineStyle = backgroundLineStyleValue ?? {};
  const makeSmoothAfterApplyingFunctions = makeSmoothAfterApplyingFunctionsValue ?? true;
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
      | null
    )[]
  ): this {
    const parts = numbers.flatMap((n): (number | readonly [number, number] | DecimalNumberOptions)[] => {
      if (n == null) return [];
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
export type AzimuthUnits = "PI radians" | "TAU radians" | "degrees" | "gradians" | null | undefined;

/** The options of PolarPlane (Manim's keyword arguments). */
export interface PolarPlaneOptions extends Omit<
  AxesOptions,
  "xRange" | "yRange" | "xLength" | "yLength" | "axisConfig"
> {
  /** True (the default): `applyFunction` makes the lines smooth after it maps them. */
  makeSmoothAfterApplyingFunctions?: boolean | null | undefined;
  radiusMax?: number | null | undefined;
  /** The width and height; by default 2 units for each unit of radius. */
  size?: number | null | undefined;
  radiusStep?: number | null | undefined;
  /** The number of azimuth lines in a turn. */
  azimuthStep?: number | null | undefined;
  azimuthUnits?: AzimuthUnits | null | undefined;
  azimuthCompactFraction?: boolean | null | undefined;
  azimuthOffset?: number | null | undefined;
  azimuthDirection?: "CCW" | "CW" | null | undefined;
  azimuthLabelBuff?: number | null | undefined;
  azimuthLabelFontSize?: number | null | undefined;
  /** NumberLine options for both axes. */
  radiusConfig?: NumberLineOptions | null | undefined;
  backgroundLineStyle?: LineStyle | null | undefined;
  fadedLineStyle?: LineStyle | null | undefined;
  fadedLineRatio?: number | null | undefined;
}

/** The fraction nearest to `x` with a denominator up to `max` (Python's `limit_denominator`). */
function fraction(x: number, max: number): [number, number] {
  return engine().fraction(x, max);
}

/** Circles and rays on axes: Manim's `PolarPlane`. */
export class PolarPlaneMobject extends AxesMobject {
  readonly #p: PolarSettings;

  constructor(
    handle: MobjectHandle,
    axes: [NumberLineMobject, NumberLineMobject],
    opts: CoordinateSystemOptions,
    polar: PolarSettings,
  ) {
    super(handle, axes, opts);
    this.#p = polar;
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
  override getVector(coords: readonly [number, number], opts?: Parameters<typeof Arrow>[2] | null | undefined): Mobject;
  override getVector(
    coords?: readonly [number, number] | null | undefined,
    opts: Parameters<typeof Arrow>[2] = {},
  ): Point | Mobject {
    if (coords == null) return super.getVector();
    return Arrow(this.c2p(0, 0), this.c2p(coords[0], coords[1]), { ...opts, buff: 0 });
  }
  prepareForNonlinearTransform(numInsertedCurves = 50): this {
    return prepareForNonlinear(this, numInsertedCurves);
  }
  /** The label of the angle `number` (a fraction of a turn) in π or τ (Manim `get_radian_label`). */
  getRadianLabel(
    number: number,
    opts: { fontSize?: number | null | undefined; color?: Color | null | undefined } = {},
  ): Mobject {
    const { fontSize: fontSizeValue, ...rest } = opts;
    const fontSize = fontSizeValue ?? 24;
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
  getCoordinateLabels(
    rValues?: readonly number[] | null | undefined,
    aValues?: readonly number[] | null | undefined,
  ): Mobject {
    const radii =
      rValues ??
      this.getXAxis()
        .getTickRange()
        .filter((r) => r >= 0);
    const rMobs = this.getXAxis().addNumbers(radii).numbers;
    const units = this.#p.azimuthUnits;
    const valueScale = units === "degrees" ? 360 : units === "gradians" ? 400 : 1;
    const specs = engine().polarLabelSpecs(
      aValues == null ? undefined : Float64Array.from(aValues),
      this.#p.azimuthStep ?? 1,
      this.#p.azimuthDirection === "CW",
      this.#p.azimuthOffset ?? 0,
      this.getRight()[0],
      valueScale,
    );
    const fs = this.#p.azimuthLabelFontSize;
    const labels = specs.map(({ turn, point, value }) => {
      const text =
        units === "PI radians" || units === "TAU radians"
          ? this.getRadianLabel(turn, { fontSize: fs })
          : units === "degrees"
            ? MathTex(`${String(Number(value.toPrecision(6)))}^{\\circ}`, { fontSize: fs })
            : units === "gradians"
              ? MathTex(`${String(Number(value.toPrecision(6)))}^{g}`, { fontSize: fs })
              : MathTex(String(Number(value.toPrecision(6))), { fontSize: fs });
      return text.nextTo(point, point, { alignedEdge: point, buff: this.#p.azimuthLabelBuff });
    });
    const all = VGroup(rMobs, VGroup(labels));
    this.coordinateLabels = all;
    return all;
  }
  /** Adds `getCoordinateLabels(rValues, aValues)` (Manim `add_coordinates`). */
  /** Adds the labels of `getCoordinateLabels(rValues, aValues)` (Manim `add_coordinates`). */
  override addCoordinates(
    rValues?: readonly number[] | null | undefined,
    aValues?: readonly number[] | null | undefined,
  ): this {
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
    radiusMax: radiusMaxValue,
    size,
    radiusStep: radiusStepValue,
    azimuthUnits: azimuthUnitsValue,
    azimuthCompactFraction: azimuthCompactFractionValue,
    azimuthOffset: azimuthOffsetValue,
    azimuthDirection: azimuthDirectionValue,
    azimuthLabelBuff: azimuthLabelBuffValue,
    azimuthLabelFontSize: azimuthLabelFontSizeValue,
    radiusConfig: radiusConfigValue,
    backgroundLineStyle: backgroundLineStyleValue,
    fadedLineStyle,
    fadedLineRatio,
    makeSmoothAfterApplyingFunctions: makeSmoothAfterApplyingFunctionsValue,
    ...axesOptions
  } = opts;
  const maxRadius = radiusMaxValue ?? FRAME_HEIGHT / 2;
  const radiusStep = radiusStepValue ?? 1;
  const azimuthUnits = oneOf("PolarPlane", "azimuthUnits", azimuthUnitsValue ?? "PI radians", [
    "PI radians",
    "TAU radians",
    "degrees",
    "gradians",
  ]);
  const azimuthCompactFraction = azimuthCompactFractionValue ?? true;
  const azimuthOffset = azimuthOffsetValue ?? 0;
  const azimuthDirection = oneOf("PolarPlane", "azimuthDirection", azimuthDirectionValue ?? "CCW", ["CCW", "CW"]);
  const azimuthLabelBuff = azimuthLabelBuffValue ?? SMALL_BUFF;
  const azimuthLabelFontSize = azimuthLabelFontSizeValue ?? 24;
  const radiusConfig = radiusConfigValue ?? {};
  const backgroundLineStyle = backgroundLineStyleValue ?? {};
  const makeSmoothAfterApplyingFunctions = makeSmoothAfterApplyingFunctionsValue ?? true;
  const steps: Record<string, number> = { "PI radians": 20, "TAU radians": 20, degrees: 36, gradians: 40, null: 1 };
  const azimuthStep = opts.azimuthStep ?? steps[azimuthUnits] ?? 1;
  const o: AxesOptions = {
    ...axesOptions,
    xRange: [-maxRadius, maxRadius, radiusStep],
    yRange: [-maxRadius, maxRadius, radiusStep],
    ...(size == null ? {} : { xLength: size, yLength: size }),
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
  const bg: LineStyle = { strokeColor: BLUE_D, strokeWidth: 2, strokeOpacity: 1, ...backgroundLineStyle };
  const faded = fadedLineStyle ?? halved(bg);
  const handle = engine().polarPlane(raw(axes[0]), raw(axes[1]), {
    radiusMax: maxRadius,
    radiusStep,
    azimuthStep,
    azimuthOffset,
    fadedLineRatio,
    unitSize: x.getUnitSize(),
    xAxisEnd: x.getEnd(),
    backgroundLineStyle: lineStyleRecord(bg),
    fadedLineStyle: lineStyleRecord(faded),
  });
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
export interface BarChartOptions extends Omit<AxesOptions, "xRange"> {
  barNames?: readonly string[] | null | undefined;
  barColors?: readonly Color[] | null | undefined;
  barWidth?: number | null | undefined;
  barFillOpacity?: number | null | undefined;
  barStrokeWidth?: number | null | undefined;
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
    opts: {
      color?: Color | null | undefined;
      fontSize?: number | null | undefined;
      buff?: number | null | undefined;
      labelConstructor?: LabelConstructor | null | undefined;
    } = {},
  ): Mobject {
    const { color, fontSize: fontSizeValue, buff: buffValue, labelConstructor: labelConstructorValue } = opts;
    const fontSize = fontSizeValue ?? 24;
    const buff = buffValue ?? MED_SMALL_BUFF;
    const labelConstructor = labelConstructorValue ?? ((t: string) => Tex(t));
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
      if (bar == null || old == null) return;
      let edge = old > 0 ? DOWN : UP;
      const limit = old > 0 ? bar.getBottom() : bar.getTop();
      if (old !== 0) {
        const quotient = value / old;
        if (quotient < 0) edge = old > 0 ? UP : DOWN;
        bar.stretchToFitHeight(Math.max(Math.abs(quotient) * bar.height, 1e-9));
        bar.moveTo(limit, { alignedEdge: edge });
      } else {
        const fresh = createBar(this, i, value);
        bar.become(fresh);
      }
      this.values[i] = value;
    });
    if (updateColors) updateBarColors(this);
    return this;
  }
}

/** The bar of `value` at position `barNumber` (Manim's private `_create_bar`). */
function createBar(chart: BarChartMobject, barNumber: number, value: number): Mobject {
  const h = Math.abs(chart.c2p(0, value)[1] - chart.c2p(0, 0)[1]);
  const w = chart.c2p(chart.barWidth, 0)[0] - chart.c2p(0, 0)[0];
  const bar = Rectangle({
    height: Math.max(h, 1e-9),
    width: w,
    strokeWidth: chart.barStrokeWidth,
    fillOpacity: chart.barFillOpacity,
  });
  return bar.nextTo(chart.c2p(barNumber + 0.5, 0), value >= 0 ? UP : DOWN, { buff: 0 });
}

/** Colours the bars with a gradient of `barColors` (Manim's private `_update_colors`). */
function updateBarColors(chart: BarChartMobject): void {
  const colors = engine().colorGradient([...chart.barColors], chart.bars.length);
  chart.bars.submobjects.forEach((bar, i) => bar.setColor(colors[i] ?? WHITE));
}

/** Makes and colours the bars (Manim's private `_add_bars`). */
function addBars(chart: BarChartMobject): void {
  chart.values.forEach((v, i) => chart.bars.add(createBar(chart, i, v)));
  updateBarColors(chart);
}

/** Manim's `BarChart(values, opts)`: a bar for each value, with the names under the x axis. */
export function BarChart(values: readonly number[], opts: BarChartOptions = {}): BarChartMobject {
  const {
    barNames,
    barColors: barColorsValue,
    barWidth: barWidthValue,
    barFillOpacity: barFillOpacityValue,
    barStrokeWidth: barStrokeWidthValue,
    ...axesOptions
  } = opts;
  const barColors = barColorsValue ?? ["#003f5c", "#58508d", "#bc5090", "#ff6361", "#ffa600"];
  const barWidth = barWidthValue ?? 0.6;
  const barFillOpacity = barFillOpacityValue ?? 0.7;
  const barStrokeWidth = barStrokeWidthValue ?? 3;
  const layout = engine().barChartLayout(
    Float64Array.from(values),
    axesOptions.yLength,
    axesOptions.yRange == null ? undefined : Float64Array.from(axesOptions.yRange),
    axesOptions.xLength,
  );
  const o: AxesOptions = {
    ...axesOptions,
    xRange: layout.xRange,
    yRange: layout.yRange,
    xLength: layout.xLength,
    yLength: layout.yLength,
    tips: axesOptions.tips ?? false,
    xAxisConfig: { fontSize: 24, labelConstructor: (t) => Tex(t), ...axesOptions.xAxisConfig },
    yAxisConfig: { includeNumbers: true, ...axesOptions.yAxisConfig },
  };
  const axes = axesOf(o, [layout.xLength, layout.yLength]);
  const chart = centred(new BarChartMobject(engine().vGroup(axes.map(raw)), axes, o));
  chart.values = [...values];
  chart.barColors = barColors;
  chart.barWidth = barWidth;
  chart.barFillOpacity = barFillOpacity;
  chart.barStrokeWidth = barStrokeWidth;
  addBars(chart);
  const children = chart.submobjects;
  chart.remove(...children);
  chart.add(chart.bars, ...children);
  if (barNames != null) {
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
  horizontalParts: Mobject | undefined | null;
  /** The parts of `divideVertically` (Manim `vertical_parts`). */
  verticalParts: Mobject | undefined | null;
  /** The title of `addTitle`. */
  title: Mobject | undefined | null;
  /** The label of `addLabel`. */
  label: string | undefined | null;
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
    const palette = engine().colorGradient([...colors], list.length);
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
  divideHorizontally(
    pList: number | readonly number[],
    colors?: readonly Color[] | null | undefined,
    vect?: Point | null | undefined,
  ): this {
    this.horizontalParts = this.getHorizontalDivision(
      pList,
      colors == null ? undefined : colors,
      vect == null ? undefined : vect,
    );
    return this.add(this.horizontalParts);
  }
  divideVertically(
    pList: number | readonly number[],
    colors?: readonly Color[] | null | undefined,
    vect?: Point | null | undefined,
  ): this {
    this.verticalParts = this.getVerticalDivision(
      pList,
      colors == null ? undefined : colors,
      vect == null ? undefined : vect,
    );
    return this.add(this.verticalParts);
  }
  /** A brace and a label on each part (Manim `get_subdivision_braces_and_labels`). A string
   * label is a `MathTex`. */
  getSubdivisionBracesAndLabels(
    parts: Mobject,
    labels: readonly (string | Mobject)[],
    direction: Point,
    opts: { buff?: number | null | undefined; minNumQuads?: number | null | undefined } = {},
  ): Mobject {
    const { buff: buffValue } = opts;
    const buff = buffValue ?? SMALL_BUFF;
    const braces = VGroup();
    const labelMobs = VGroup();
    parts.submobjects.forEach((part, i) => {
      const label = labels[i];
      if (label == null) return;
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
    opts: { buff?: number | null | undefined } = {},
  ): Mobject {
    const parts =
      this.horizontalParts ??
      wrong("getSideBracesAndLabels", "the space has no horizontal parts", "call divideHorizontally first");
    return this.getSubdivisionBracesAndLabels(parts, labels, direction, opts);
  }
  getTopBracesAndLabels(
    labels: readonly (string | Mobject)[],
    opts: { buff?: number | null | undefined } = {},
  ): Mobject {
    const parts =
      this.verticalParts ??
      wrong("getTopBracesAndLabels", "the space has no vertical parts", "call divideVertically first");
    return this.getSubdivisionBracesAndLabels(parts, labels, UP, opts);
  }
  getBottomBracesAndLabels(
    labels: readonly (string | Mobject)[],
    opts: { buff?: number | null | undefined } = {},
  ): Mobject {
    const parts =
      this.verticalParts ??
      wrong("getBottomBracesAndLabels", "the space has no vertical parts", "call divideVertically first");
    return this.getSubdivisionBracesAndLabels(parts, labels, DOWN, opts);
  }
  /** Adds the braces and labels of the parts (Manim `add_braces_and_labels`). */
  addBracesAndLabels(): this {
    for (const parts of [this.horizontalParts, this.verticalParts]) {
      const marks = parts == null ? undefined : this.#marks.get(parts);
      if (marks != null) this.add(marks.braces, marks.labels);
    }
    return this;
  }
}

/** Manim's `SampleSpace(opts)`: a dark grey 3 × 3 square. */
export function SampleSpace(
  opts: {
    height?: number | null | undefined;
    width?: number | null | undefined;
    fillColor?: Color | null | undefined;
    fillOpacity?: number | null | undefined;
    strokeWidth?: number | null | undefined;
    strokeColor?: Color | null | undefined;
    defaultLabelScaleVal?: number | null | undefined;
  } = {},
): SampleSpaceMobject {
  const {
    height: heightValue,
    width: widthValue,
    fillColor: fillColorValue,
    fillOpacity: fillOpacityValue,
    strokeWidth: strokeWidthValue,
    strokeColor: strokeColorValue,
    defaultLabelScaleVal: defaultLabelScaleValValue,
  } = opts;
  const height = heightValue ?? 3;
  const width = widthValue ?? 3;
  const fillColor = fillColorValue ?? DARK_GREY;
  const fillOpacity = fillOpacityValue ?? 1;
  const strokeWidth = strokeWidthValue ?? 0.5;
  const strokeColor = strokeColorValue ?? LIGHT_GREY;
  const defaultLabelScaleVal = defaultLabelScaleValValue ?? 1;
  const rect = Rectangle({ height, width, fillColor, fillOpacity, strokeWidth, strokeColor });
  const space = new SampleSpaceMobject(raw(rect));
  space.defaultLabelScaleVal = defaultLabelScaleVal;
  return space;
}
