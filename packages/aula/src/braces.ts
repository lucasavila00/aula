// Manim CE's braces: Brace (with CE's outline, in any direction), BraceBetweenPoints, ArcBrace,
// BraceLabel and BraceText.
import { engine } from "./run-engine.ts";
import {
  type Animation,
  type MathTexMobject,
  type ShapeStyleOptions,
  DOWN,
  MED_SMALL_BUFF,
  MathTex,
  Mobject,
  ORIGIN,
  Tex,
  Text,
  VGroup,
  ink,
  mul,
  norm,
  raw,
  split,
  sub,
} from "./engine.ts";
import type { Point, Mobject as RawMobject } from "aula-engine";
import { FadeIn, GrowFromCenter, AnimationGroup } from "./animations.ts";
import { Line } from "./geometry.ts";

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

  /** @internal */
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
export interface BraceOptions extends ShapeStyleOptions {
  buff?: number | null | undefined;
  /** Larger values make the straight parts longer and the curves shorter. */
  sharpness?: number | null | undefined;
}

function styleBrace(brace: BraceMobject, opts: BraceOptions): BraceMobject {
  const {
    strokeWidth: strokeWidthValue = 0,
    fillOpacity: fillOpacityValue = 1,
    color: colorValue = ink(),
    ...style
  } = opts;
  const strokeWidth = strokeWidthValue ?? 0;
  const fillOpacity = fillOpacityValue ?? 1;
  const color = colorValue ?? ink();
  brace.setColor(color);
  brace.setFill(style.fillColor ?? color, { opacity: fillOpacity });
  brace.setStroke(style.strokeColor ?? color, { width: strokeWidth, opacity: style.strokeOpacity ?? 1 });
  return brace;
}

/** A curly brace `buff` from `mobject`, on its side in `direction` (any direction), as wide as
 * the mobject seen from there (Manim `Brace`, with Manim's outline). */
export function Brace(mobject: Mobject, direction: Point = DOWN, opts: BraceOptions = {}): BraceMobject {
  const { buff: buffValue = 0.2, sharpness: sharpnessValue = 2 } = opts;
  const buff = buffValue ?? 0.2;
  const sharpness = sharpnessValue ?? 2;
  const shape = engine().brace(raw(mobject), direction, buff, sharpness);
  return styleBrace(new BraceMobject(shape.mobject, shape.tip), opts);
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

/** A brace bent along `arc` (Manim `ArcBrace`): `m.RIGHT` (the default) outside, `m.LEFT`
 * inside. */
export function ArcBrace(
  arc?: Mobject | null | undefined,
  direction: Point = [1, 0],
  opts: BraceOptions = {},
): BraceMobject {
  const { buff: buffValue = 0.2, sharpness: sharpnessValue = 2 } = opts;
  const buff = buffValue ?? 0.2;
  const sharpness = sharpnessValue ?? 2;
  const shape = engine().arcBrace(arc == null ? undefined : raw(arc), direction, buff, sharpness);
  return styleBrace(new BraceMobject(shape.mobject, shape.tip), opts);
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

  /** @internal */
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
    engine().vGroup([raw(brace), raw(label)]),
    { brace, label },
    { braceDirection, labelConstructor, fontSize },
  );
}

/** `BraceLabel` with a `Text` label (Manim `BraceText`). */
export function BraceText(obj: Mobject, text: string, opts: BraceLabelOptions = {}): BraceLabelMobject {
  return BraceLabel(obj, text, { labelConstructor: (t, o) => Text(t, o), ...opts });
}
