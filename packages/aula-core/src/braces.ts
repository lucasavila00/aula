// Manim CE's braces: Brace (with CE's outline, in any direction), BraceBetweenPoints, ArcBrace,
// BraceLabel and BraceText.
import {
  type Animation,
  type MathTexMobject,
  type StyleOptions,
  DL,
  DOWN,
  DR,
  MED_SMALL_BUFF,
  MathTex,
  Mobject,
  ORIGIN,
  PI,
  polyline,
  Tex,
  Text,
  UL,
  VGroup,
  ink,
  add,
  mul,
  norm,
  raw,
  split,
  sub,
} from "./engine.ts";
import type { Point } from "./generated/interfaces/aula-engine-types.js";
import { FadeIn, GrowFromCenter, AnimationGroup } from "./animations.ts";
import { Arc, Line } from "./geometry.ts";
import { engine } from "./load.ts";
import type { Mobject as RawMobject } from "./generated/interfaces/aula-engine-engine.js";

/** Manim's brace outline, an SVG path; `{0}` and `{1}` are the lengths of the straight parts. */
const BRACE_PATH =
  "m0.01216 0c-0.01152 0-0.01216 6.103e-4 -0.01216 0.01311v0.007762c0.06776 0.122 0.1799 0.1455 " +
  "0.2307 0.1455h{0}c0.03046 3.899e-4 0.07964 0.00449 0.1246 0.02636 0.0537 0.02695 0.07418 " +
  "0.05816 0.08648 0.07769 0.001562 0.002538 0.004539 0.002563 0.01098 0.002563 0.006444-2e-8 " +
  "0.009421-2.47e-5 0.01098-0.002563 0.0123-0.01953 0.03278-0.05074 0.08648-0.07769 0.04491" +
  "-0.02187 0.09409-0.02597 0.1246-0.02636h{0}c0.05077 0 0.1629-0.02346 0.2307-0.1455v-0.007762" +
  "c-1.78e-6 -0.0125-6.365e-4 -0.01311-0.01216-0.01311-0.006444-3.919e-8 -0.009348 2.448e-5 " +
  "-0.01091 0.002563-0.0123 0.01953-0.03278 0.05074-0.08648 0.07769-0.04491 0.02187-0.09416 " +
  "0.02597-0.1246 0.02636h{1}c-0.04786 0-0.1502 0.02094-0.2185 0.1256-0.06833-0.1046-0.1706" +
  "-0.1256-0.2185-0.1256h{1}c-0.03046-3.899e-4 -0.07972-0.004491-0.1246-0.02636-0.0537-0.02695" +
  "-0.07418-0.05816-0.08648-0.07769-0.001562-0.002538-0.004467-0.002563-0.01091-0.002563z";

/** The width of the outline with no straight parts (Manim's `default_min_width`). */
const MIN_WIDTH = 0.90552;

/** The control points of a relative SVG path with `m`, `c`, `h`, `v` and `z`, four for each
 * curve, with y up (the SVG's y is down). */
function svgPoints(d: string): Point[] {
  const tokens = d.match(/[mchvz]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? [];
  const out: Point[] = [];
  let pen: Point = [0, 0];
  let start: Point = [0, 0];
  let command = "";
  let i = 0;
  const num = (): number => Number(tokens[i++]);
  const line = (to: Point): void => {
    out.push(pen, add(pen, mul(sub(to, pen), 1 / 3)), add(pen, mul(sub(to, pen), 2 / 3)), to);
    pen = to;
  };
  while (i < tokens.length) {
    const t = tokens[i] ?? "";
    if (/[mchvz]/.test(t)) {
      command = t;
      i++;
      if (command === "z") {
        if (norm(sub(pen, start)) > 1e-9) line(start);
        continue;
      }
    }
    if (command === "m") {
      pen = add(pen, [num(), num()]);
      start = pen;
      command = "l";
    } else if (command === "c") {
      const [a, b, c] = [add(pen, [num(), num()]), add(pen, [num(), num()]), add(pen, [num(), num()])];
      out.push(pen, a, b, c);
      pen = c;
    } else if (command === "h") line(add(pen, [num(), 0]));
    else if (command === "v") line(add(pen, [0, num()]));
    else i++;
  }
  return out.map(([x, y]) => [x, -y]);
}

/** The options of `putAtTip`, `getText` and `getTex` of a Brace. */
export interface PutAtTipOptions {
  /** True (the default): `nextTo` the tip. False: the centre goes out from the tip. */
  useNextTo?: boolean | null | undefined;
  buff?: number | null | undefined;
  alignedEdge?: Point | null | undefined;
}

/** A brace: Manim's `Brace`, with its label methods. */
export class BraceMobject extends Mobject {
  readonly #tip: number;

  constructor(handle: RawMobject, tip: number) {
    super(handle);
    this.#tip = tip;
  }
  override copy(): BraceMobject {
    return new BraceMobject(raw(this).copy(), this.#tip);
  }
  /** The point of the tip (Manim `get_tip`). */
  getTip(): Point {
    return this.getPoints()[this.#tip] ?? this.getCenter();
  }
  /** The unit vector from the centre to the tip (Manim `get_direction`). */
  override getDirection(): Point {
    const v = sub(this.getTip(), this.getCenter());
    const n = norm(v);
    return n === 0 ? DOWN : mul(v, 1 / n);
  }
  /** Puts `mob` at the tip and returns the brace (Manim `put_at_tip`). */
  putAtTip(mob: Mobject, opts: PutAtTipOptions = {}): this {
    const { useNextTo: useNextToValue = true, buff: buffValue = MED_SMALL_BUFF, alignedEdge } = opts;
    const useNextTo = useNextToValue ?? true;
    const buff = buffValue ?? MED_SMALL_BUFF;
    const d = this.getDirection();
    if (useNextTo) {
      mob.nextTo(this.getTip(), [Math.round(d[0]), Math.round(d[1])], {
        buff,
        ...(alignedEdge == null ? {} : { alignedEdge }),
      });
    } else mob.moveTo(this.getTip()).shift(mul(d, mob.width / 2 + buff));
    return this;
  }
  /** A `Tex` of the strings, at the tip (Manim `get_text`). */
  getText(...text: (string | PutAtTipOptions)[]): MathTexMobject {
    const [strings, o] = split<string, PutAtTipOptions>(text);
    const label = Tex(...strings);
    this.putAtTip(label, o == null ? undefined : o);
    return label;
  }
  /** A `MathTex` of the strings, at the tip (Manim `get_tex`). */
  getTex(...tex: (string | PutAtTipOptions)[]): MathTexMobject {
    const [strings, o] = split<string, PutAtTipOptions>(tex);
    const label = MathTex(...strings);
    this.putAtTip(label, o == null ? undefined : o);
    return label;
  }
}

/** A brace as a type: what Brace returns. */
export type Brace = BraceMobject;

/** The options of Brace (Manim's keyword arguments). */
export interface BraceOptions extends StyleOptions {
  buff?: number | null | undefined;
  /** Larger values make the straight parts longer and the curves shorter. */
  sharpness?: number | null | undefined;
}

/** A curly brace `buff` from `mobject`, on its side in `direction` (any direction), as wide as
 * the mobject seen from there (Manim `Brace`, with Manim's outline). */
export function Brace(mobject: Mobject, direction: Point = DOWN, opts: BraceOptions = {}): BraceMobject {
  const {
    buff: buffValue = 0.2,
    sharpness: sharpnessValue = 2,
    strokeWidth: strokeWidthValue = 0,
    fillOpacity: fillOpacityValue = 1,
    color: colorValue = ink(),
    ...style
  } = opts;
  const buff = buffValue ?? 0.2;
  const sharpness = sharpnessValue ?? 2;
  const strokeWidth = strokeWidthValue ?? 0;
  const fillOpacity = fillOpacityValue ?? 1;
  const color = colorValue ?? ink();
  const angle = -Math.atan2(direction[0], direction[1]) + PI;
  const turned = mobject.copy().rotate(-angle, { aboutPoint: ORIGIN });
  const left = turned.getCorner(DL);
  const targetWidth = turned.getCorner(DR)[0] - left[0];
  const linear = Math.max(0, (targetWidth * sharpness - MIN_WIDTH) / 2);
  const points = svgPoints(BRACE_PATH.replaceAll("{0}", String(linear)).replaceAll("{1}", String(-linear)));
  const outline = polyline([0, 0], [1, 0]).setPoints(points);
  const bottom = outline.getBottom();
  const tip = points.reduce(
    (best, p, i) => (norm(sub(p, bottom)) < norm(sub(points[best] ?? p, bottom)) ? i : best),
    0,
  );
  outline.setColor(color);
  outline.setFill(style.fillColor ?? color, { opacity: fillOpacity });
  outline.setStroke(style.strokeColor ?? color, { width: strokeWidth, opacity: style.strokeOpacity ?? 1 });
  outline.stretchToFitWidth(targetWidth);
  outline.shift(add(sub(left, outline.getCorner(UL)), mul(DOWN, buff)));
  outline.rotate(angle, { aboutPoint: ORIGIN });
  return new BraceMobject(raw(outline), tip);
}

/** A brace along the line from `point1` to `point2` (Manim `BraceBetweenPoints`). With no
 * `direction`, it is on the right of the way from `point1` to `point2`. */
export function BraceBetweenPoints(
  point1: Point,
  point2: Point,
  direction: Point = ORIGIN,
  opts: BraceOptions = {},
): BraceMobject {
  const v = sub(point2, point1);
  const d: Point = direction[0] === 0 && direction[1] === 0 ? [v[1], -v[0]] : direction;
  return Brace(Line(point1, point2), d, opts);
}

const sq = (q: Point): number => q[0] * q[0] + q[1] * q[1];

/** The centre, radius, start angle and signed angle of an arc, from its points. */
function arcGeometry(arc: Mobject): { center: Point; radius: number; startAngle: number; angle: number } {
  const [a, b, c] = [arc.pointFromProportion(0), arc.pointFromProportion(1 / 3), arc.pointFromProportion(2 / 3)];
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  const center: Point = [
    (sq(a) * (b[1] - c[1]) + sq(b) * (c[1] - a[1]) + sq(c) * (a[1] - b[1])) / d,
    (sq(a) * (c[0] - b[0]) + sq(b) * (a[0] - c[0]) + sq(c) * (b[0] - a[0])) / d,
  ];
  const at = (q: Point): number => Math.atan2(q[1] - center[1], q[0] - center[0]);
  let angle = 0;
  let prev = at(a);
  for (let i = 1; i <= 64; i++) {
    const next = at(arc.pointFromProportion(i / 64));
    let step = next - prev;
    while (step > PI) step -= 2 * PI;
    while (step < -PI) step += 2 * PI;
    angle += step;
    prev = next;
  }
  return { center, radius: norm(sub(a, center)), startAngle: at(a), angle };
}

/** A brace bent along `arc` (Manim `ArcBrace`): `m.RIGHT` (the default) outside, `m.LEFT`
 * inside. */
export function ArcBrace(
  arc?: Mobject | null | undefined,
  direction: Point = [1, 0],
  opts: BraceOptions = {},
): BraceMobject {
  const shape = arc ?? Arc({ startAngle: -1, angle: 2, radius: 1 });
  const { center, radius, startAngle, angle } = arcGeometry(shape);
  const line = Line([0, startAngle], [0, startAngle + angle]);
  let brace: BraceMobject;
  if (radius >= 1) {
    line.scale(radius, { aboutPoint: ORIGIN });
    brace = Brace(line, direction, opts);
    brace.scale(1 / radius, { aboutPoint: ORIGIN });
  } else brace = Brace(line, direction, opts);
  brace.shift([Math.log(Math.max(radius, 0.3)), 0]);
  brace.applyFunction(([x, y]) => [Math.exp(x) * Math.cos(y), Math.exp(x) * Math.sin(y)]);
  return brace.shift(center);
}

/** A label maker of BraceLabel: `m.MathTex`, `m.Tex` or `m.Text`. */
export type LabelConstructor = (text: string, opts: { fontSize?: number | null | undefined }) => Mobject;

/** The options of BraceLabel (Manim's keyword arguments). */
export interface BraceLabelOptions {
  braceDirection?: Point | null | undefined;
  labelConstructor?: LabelConstructor | null | undefined;
  fontSize?: number | null | undefined;
  buff?: number | null | undefined;
  braceConfig?: BraceOptions | null | undefined;
}

/** A brace and its label: Manim's `BraceLabel`. */
export class BraceLabelMobject extends Mobject {
  brace: BraceMobject;
  label: Mobject;
  readonly braceDirection: Point;
  readonly labelConstructor: LabelConstructor;
  readonly #fontSize: number;

  constructor(
    handle: RawMobject,
    parts: { brace: BraceMobject; label: Mobject },
    o: { braceDirection: Point; labelConstructor: LabelConstructor; fontSize: number },
  ) {
    super(handle);
    this.brace = parts.brace;
    this.label = parts.label;
    this.braceDirection = o.braceDirection;
    this.labelConstructor = o.labelConstructor;
    this.#fontSize = o.fontSize;
  }
  override copy(): BraceLabelMobject {
    const handle = raw(this).copy();
    const c = new BraceLabelMobject(
      handle,
      { brace: this.brace, label: this.label },
      {
        braceDirection: this.braceDirection,
        labelConstructor: this.labelConstructor,
        fontSize: this.#fontSize,
      },
    );
    const [brace, label] = c.submobjects;
    if (brace instanceof BraceMobject) c.brace = brace;
    if (label != null) c.label = label;
    return c;
  }
  /** `braceAnim(brace)` with `labelAnim(label)` (Manim `creation_anim`). */
  creationAnim(
    labelAnim: (m: Mobject) => Animation = FadeIn,
    braceAnim: (m: Mobject) => Animation = GrowFromCenter,
  ): Animation {
    return AnimationGroup(braceAnim(this.brace), labelAnim(this.label));
  }
  /** A new brace on `obj` (an array is grouped), with the label at its tip (Manim `shift_brace`). */
  shiftBrace(obj: Mobject | readonly Mobject[], opts: BraceOptions = {}): this {
    const target = obj instanceof Mobject ? obj : VGroup(obj);
    const brace = Brace(target, this.braceDirection, opts);
    this.remove(this.brace);
    this.brace = brace;
    brace.putAtTip(this.label);
    this.add(brace);
    return this;
  }
  /** A new label of the strings, at the tip (Manim `change_label`). */
  changeLabel(...text: (string | { fontSize?: number | null | undefined })[]): this {
    const [strings, o = {}] = split<string, { fontSize?: number | null | undefined }>(text);
    this.remove(this.label);
    this.label = this.labelConstructor(strings.join(" "), { fontSize: o?.fontSize ?? this.#fontSize });
    this.brace.putAtTip(this.label);
    this.add(this.label);
    return this;
  }
  /** `shiftBrace(obj)` then `changeLabel(...text)` (Manim `change_brace_label`). */
  changeBraceLabel(
    obj: Mobject | readonly Mobject[],
    ...text: (string | { fontSize?: number | null | undefined })[]
  ): this {
    return this.shiftBrace(obj).changeLabel(...text);
  }
}

/** Manim's `BraceLabel(obj, text, { braceDirection, labelConstructor, fontSize, buff, braceConfig })`:
 * a brace on `obj` and a `MathTex` label at its tip. */
export function BraceLabel(
  obj: Mobject,
  text: string | readonly string[],
  opts: BraceLabelOptions = {},
): BraceLabelMobject {
  const {
    braceDirection: braceDirectionValue = DOWN,
    labelConstructor: labelConstructorValue = (t: string, o: { fontSize?: number | null | undefined }) => MathTex(t, o),
    fontSize: fontSizeValue = 48,
    buff: buffValue = 0.2,
    braceConfig: braceConfigValue = {},
  } = opts;
  const braceDirection = braceDirectionValue ?? DOWN;
  const labelConstructor =
    labelConstructorValue ?? ((t: string, o: { fontSize?: number | null | undefined }) => MathTex(t, o));
  const fontSize = fontSizeValue ?? 48;
  const buff = buffValue ?? 0.2;
  const braceConfig = braceConfigValue ?? {};
  const brace = Brace(obj, braceDirection, { buff, ...braceConfig });
  const label = labelConstructor(typeof text === "string" ? text : text.join(" "), { fontSize });
  brace.putAtTip(label);
  return new BraceLabelMobject(
    engine.vGroup([raw(brace), raw(label)]),
    { brace, label },
    { braceDirection, labelConstructor, fontSize },
  );
}

/** `BraceLabel` with a `Text` label (Manim `BraceText`). */
export function BraceText(obj: Mobject, text: string, opts: BraceLabelOptions = {}): BraceLabelMobject {
  return BraceLabel(obj, text, { labelConstructor: (t, o) => Text(t, o), ...opts });
}
