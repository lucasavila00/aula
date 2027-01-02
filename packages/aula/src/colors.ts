// Manim CE's colour functions (manim/utils/color/core.py): `ManimColor`, `HSV` and the
// conversions. A colour that a shape takes is a `"#RRGGBB"` string; a ManimColor gives one with
// `toHex()`. The conversions that CE gives as a ManimColor give the string here, so that they go
// straight into a `color` option.
import { count } from "./numbers.ts";
import { engine, runRandom, SeededRandom } from "./run-engine.ts";
import * as palette from "./generated/colors-palette.ts";
import { BLACK, PURE_YELLOW, WHITE, YELLOW } from "./engine.ts";
import { fault, type Color } from "aula-engine";

/** `[r, g, b, a]`, each from 0 to 1. */
export type Rgba = readonly [number, number, number, number];

/** What `ManimColor` parses (Manim `ParsableManimColor`): `"#RRGGBB"`, `"#RGB"`, `"#RRGGBBAA"`,
 * `"0xRRGGBB"`, a palette name such as `"blue_c"`, an integer `0xRRGGBB`, `[r, g, b]` or
 * `[r, g, b, a]` (from 0 to 1 when no number is above 1, else from 0 to 255), or a ManimColor. */
export type ParsableManimColor = string | number | readonly number[] | ManimColorObject;

/** The palette names of `ManimColor("name")`: the CE palette, upper case. The order is the order
 * of the seeded picks of `RandomColorGenerator` and `randomColor`: the names sorted, as Node gives
 * the keys of a module, and not the order of a bundler or a test runner. */
const names = new Map<string, Color>([
  ...Object.entries(palette)
    .toSorted(([a], [b]) => (a < b ? -1 : 1))
    .flatMap(([k, v]) => (typeof v === "string" ? [[k, v] as const] : [])),
  ["WHITE", WHITE],
  ["BLACK", BLACK],
  ["YELLOW", YELLOW],
  ["PURE_YELLOW", PURE_YELLOW],
]);

/** The hex string of a colour string: a palette name gives its colour. */
function hexOfString(value: string): string {
  if (/^(#|0x)/i.test(value)) return value;
  return (
    names.get(value.toUpperCase()) ??
    fault(
      `ManimColor: no colour is named ${JSON.stringify(value)}`,
      'write "#RRGGBB", 0xRRGGBB, a list of 3 or 4 numbers such as [0.5, 0, 1], or the name of a colour of m such as "blue_c"',
    )
  );
}

function parse(value: ParsableManimColor | undefined | null, alpha: number): Rgba {
  if (value == null) return [0, 0, 0, alpha];
  if (value instanceof ManimColorObject) return value.toRgba();
  if (typeof value === "number")
    return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255, alpha];
  if (typeof value === "string") return engine().colorChannels(hexOfString(value), alpha);
  if (value.length !== 3 && value.length !== 4) {
    return fault(`ManimColor: a list of numbers must have 3 or 4 numbers; got ${count(value.length)}`);
  }
  const floats = value.every((x) => x <= 1);
  const scaled = floats ? [...value] : value.map((x) => x / 255);
  return [scaled[0] ?? 0, scaled[1] ?? 0, scaled[2] ?? 0, value.length === 4 ? (scaled[3] ?? 1) : alpha];
}

/** The hex form of a colour for the engine, with its alpha. */
function hexOf(color: ParsableManimColor): Color {
  return typeof color === "string" ? hexOfString(color) : ManimColor(color).toHex(true);
}

/** A colour with an alpha: Manim's `ManimColor`. `toHex()` gives the `"#RRGGBB"` string that
 * shapes take; `String(color)` gives the same. */
export class ManimColorObject {
  readonly #rgba: Rgba;

  constructor(rgba: Rgba) {
    this.#rgba = rgba;
  }

  /** A new colour of the class of this one, from red, green, blue and alpha. */
  protected make(rgba: Rgba): this {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- each subclass takes rgba in its constructor
    return new (this.constructor as new (rgba: Rgba) => this)(rgba);
  }

  toInteger(): number {
    const [r, g, b] = this.toIntRgb();
    return (r << 16) | (g << 8) | b;
  }
  toRgb(): [number, number, number] {
    const [r, g, b] = this.toRgba();
    return [r, g, b];
  }
  toIntRgb(): [number, number, number] {
    const [r, g, b] = this.toRgb();
    return [Math.trunc(r * 255), Math.trunc(g * 255), Math.trunc(b * 255)];
  }
  toRgba(): [number, number, number, number] {
    const [r, g, b, a] = this.#rgba;
    return [r, g, b, a];
  }
  toIntRgba(): [number, number, number, number] {
    const [r, g, b, a] = this.toRgba();
    return [Math.trunc(r * 255), Math.trunc(g * 255), Math.trunc(b * 255), Math.trunc(a * 255)];
  }
  toRgbaWithAlpha(alpha: number): [number, number, number, number] {
    return [...this.toRgb(), alpha];
  }
  toIntRgbaWithAlpha(alpha: number): [number, number, number, number] {
    const [r, g, b] = this.toIntRgb();
    return [r, g, b, Math.trunc(alpha * 255)];
  }
  /** `"#RRGGBB"`, or `"#RRGGBBAA"` with `withAlpha`. */
  toHex(withAlpha = false): Color {
    return engine().colorHex(this.toRgba(), withAlpha);
  }
  toHsv(): [number, number, number] {
    return engine().rgbToHsv(this.toRgb());
  }
  toHsl(): [number, number, number] {
    return engine().rgbToHsl(this.toRgb());
  }
  /** `1 - r`, `1 - g`, `1 - b` (and `1 - alpha` with `withAlpha`). */
  invert(withAlpha = false): this {
    const [r, g, b, a] = this.toRgba();
    return this.make([1 - r, 1 - g, 1 - b, withAlpha ? 1 - a : a]);
  }
  interpolate(other: ManimColorObject, alpha: number): this {
    const [r, g, b, a] = this.toRgba();
    const [r2, g2, b2, a2] = other.toRgba();
    const mix = (x: number, y: number): number => x * (1 - alpha) + y * alpha;
    return this.make([mix(r, r2), mix(g, g2), mix(b, b2), mix(a, a2)]);
  }
  /** Mixes `blend` of black in, and keeps the alpha. */
  darker(blend = 0.2): this {
    return this.interpolate(ManimColor(BLACK), blend).opacity(this.toRgba()[3]);
  }
  /** Mixes `blend` of white in, and keeps the alpha. */
  lighter(blend = 0.2): this {
    return this.interpolate(ManimColor(WHITE), blend).opacity(this.toRgba()[3]);
  }
  /** `light` (white) when the luminance (YIQ) is below `threshold`, else `dark` (black). */
  contrasting(
    threshold = 0.5,
    light?: ManimColorObject | null | undefined,
    dark?: ManimColorObject | null | undefined,
  ): ManimColorObject {
    const [r, g, b] = this.toRgb();
    const luminance = 0.3 * r + 0.59 * g + 0.11 * b;
    if (luminance < threshold) return light ?? ManimColor(WHITE);
    return dark ?? ManimColor(BLACK);
  }
  /** The colour with this alpha. */
  opacity(opacity: number): this {
    const [r, g, b] = this.toRgb();
    return this.make([r, g, b, opacity]);
  }
  /** The colour as another class: `color.into(m.HSV)`. */
  into<T extends ManimColorObject>(classType: (value: ParsableManimColor) => T): T {
    return classType(this);
  }
  fromRgb(rgb: readonly number[], alpha = 1): ManimColorObject {
    return ManimColor.fromRgb(rgb, alpha);
  }
  fromRgba(rgba: readonly number[]): ManimColorObject {
    return ManimColor.fromRgba(rgba);
  }
  fromHex(hexStr: string, alpha = 1): ManimColorObject {
    return ManimColor.fromHex(hexStr, alpha);
  }
  fromHsv(hsv: readonly [number, number, number], alpha = 1): ManimColorObject {
    return ManimColor.fromHsv(hsv, alpha);
  }
  fromHsl(hsl: readonly [number, number, number], alpha = 1): ManimColorObject {
    return ManimColor.fromHsl(hsl, alpha);
  }
  parse(color: ParsableManimColor, alpha = 1): ManimColorObject {
    return ManimColor.parse(color, alpha);
  }
  /** True when the red, green, blue and alpha are all close (Manim `==`). */
  equals(other: ManimColorObject): boolean {
    const p = this.toRgba();
    const q = other.toRgba();
    return p.every((x, i) => Math.abs(x - (q[i] ?? 0)) <= 1e-8 + 1e-5 * Math.abs(q[i] ?? 0));
  }
  toString(): string {
    return this.toHex();
  }
}

/** A colour with an alpha (Manim `ManimColor(value, alpha)`). */
export function ManimColor(value?: ParsableManimColor | null | undefined, alpha = 1): ManimColorObject {
  return new ManimColorObject(parse(value, alpha));
}
ManimColor.fromRgb = (rgb: readonly number[], alpha = 1): ManimColorObject => ManimColor(rgb.slice(0, 3), alpha);
ManimColor.fromRgba = (rgba: readonly number[]): ManimColorObject => ManimColor(rgba);
ManimColor.fromHex = (hexStr: string, alpha = 1): ManimColorObject => ManimColor(hexStr, alpha);
ManimColor.fromHsv = (hsv: readonly [number, number, number], alpha = 1): ManimColorObject =>
  new ManimColorObject([...engine().hsvToRgb([...hsv]), alpha]);
ManimColor.fromHsl = (hsl: readonly [number, number, number], alpha = 1): ManimColorObject =>
  new ManimColorObject([...engine().hslToRgb([...hsl]), alpha]);
ManimColor.parse = (color: ParsableManimColor, alpha = 1): ManimColorObject => ManimColor(color, alpha);

/** A ManimColor as a type. */
export type ManimColor = ManimColorObject;
/** Manim's `RGBA`: another name of `ManimColor`. */
export const RGBA: typeof ManimColor = Object.assign(
  (value?: ParsableManimColor | null | undefined, alpha = 1): ManimColorObject => ManimColor(value, alpha),
  ManimColor,
);
export type RGBA = ManimColorObject;

/** A ManimColor that keeps hue, saturation and value (Manim `HSV`). */
export class HSVObject extends ManimColorObject {
  #hsv: [number, number, number];

  constructor(rgba: Rgba) {
    super(rgba);
    const [r, g, b] = rgba;
    this.#hsv = engine().rgbToHsv([r, g, b]);
  }
  override toRgba(): [number, number, number, number] {
    return [...engine().hsvToRgb(this.#hsv), super.toRgba()[3]];
  }
  get hue(): number {
    return this.#hsv[0];
  }
  set hue(hue: number) {
    this.#hsv[0] = hue;
  }
  get saturation(): number {
    return this.#hsv[1];
  }
  set saturation(saturation: number) {
    this.#hsv[1] = saturation;
  }
  get value(): number {
    return this.#hsv[2];
  }
  set value(value: number) {
    this.#hsv[2] = value;
  }
  get h(): number {
    return this.hue;
  }
  set h(hue: number) {
    this.hue = hue;
  }
  get s(): number {
    return this.saturation;
  }
  set s(saturation: number) {
    this.saturation = saturation;
  }
  get v(): number {
    return this.value;
  }
  set v(value: number) {
    this.value = value;
  }
}

/** A colour from hue, saturation and value, each from 0 to 1 (Manim `HSV`). A ManimColor or
 * another parsable colour becomes HSV too: `HSV(m.BLUE)`. */
export function HSV(hsv: readonly number[] | ParsableManimColor, alpha = 1): HSVObject {
  if (Array.isArray(hsv) && (hsv.length === 3 || hsv.length === 4)) {
    const [h = 0, s = 0, v = 0, a = alpha] = hsv;
    return new HSVObject([...engine().hsvToRgb([h, s, v]), a]);
  }
  return new HSVObject(parse(hsv, alpha));
}
export type HSV = HSVObject;

/** `[r, g, b]` from 0 to 1. */
export function colorToRgb(color: ParsableManimColor): [number, number, number] {
  return ManimColor(color).toRgb();
}
export function colorToRgba(color: ParsableManimColor, alpha = 1): [number, number, number, number] {
  return ManimColor(color).toRgbaWithAlpha(alpha);
}
/** `[r, g, b]` from 0 to 255. */
export function colorToIntRgb(color: ParsableManimColor): [number, number, number] {
  return ManimColor(color).toIntRgb();
}
export function colorToIntRgba(color: ParsableManimColor, alpha = 1): [number, number, number, number] {
  return ManimColor(color).toIntRgbaWithAlpha(alpha);
}
/** The `"#RRGGBB"` colour of `[r, g, b]` (from 0 to 1, or from 0 to 255 when a number is above 1). */
export function rgbToColor(rgb: readonly number[]): Color {
  return ManimColor.fromRgb(rgb).toHex();
}
export function rgbaToColor(rgba: readonly number[]): Color {
  return ManimColor.fromRgba(rgba).toHex();
}
export function rgbToHex(rgb: readonly number[]): Color {
  return ManimColor.fromRgb(rgb).toHex();
}
export function hexToRgb(hexCode: string): [number, number, number] {
  return ManimColor(hexCode).toRgb();
}
/** `1 - r`, `1 - g`, `1 - b`, as `"#RRGGBB"`. */
export function invertColor(color: ParsableManimColor): Color {
  return ManimColor(color).invert().toHex();
}
/** `lengthOfOutput` colours evenly between the reference colours, as `"#RRGGBB"`. */
export function colorGradient(referenceColors: readonly ParsableManimColor[], lengthOfOutput: number): Color[] {
  return engine().colorGradient(referenceColors.map(hexOf), lengthOfOutput);
}
/** The colour `alpha` of the way from `color1` to `color2`, as `"#RRGGBB"`. */
export function interpolateColor(color1: ParsableManimColor, color2: ParsableManimColor, alpha: number): Color {
  return engine().colorMix(hexOf(color1), hexOf(color2), alpha);
}
/** The mean of the red, green and blue of the colours, as `"#RRGGBB"`. */
export function averageColor(...colors: ParsableManimColor[]): Color {
  const rgbs = colors.map(colorToRgb);
  const mean = [0, 1, 2].map((i) => rgbs.reduce((sum, c) => sum + (c[i] ?? 0), 0) / rgbs.length);
  return rgbToColor(mean);
}

/** Picks colours from a list (Manim `RandomColorGenerator`). The same seed gives the same
 * colours; with no seed, the seed is 0, so each build of a video has the same colours. */
export class RandomColorGeneratorObject {
  readonly #random: SeededRandom;
  readonly #colors: readonly Color[];

  constructor(seed: number, colors: readonly Color[]) {
    this.#random = new SeededRandom(seed);
    this.#colors = colors;
  }
  /** The next colour, as `"#RRGGBB"`. An arrow property, so it stays bound to this generator
   * when it is handed out bare (`randomColor` below): a method would lose its private fields. */
  readonly next = (): Color => this.#colors[Math.floor(this.#random.next() * this.#colors.length)] ?? WHITE;
}

/** `RandomColorGenerator(seed, sampleColors)`: `sampleColors` is the CE palette by default. */
export function RandomColorGenerator(
  seed = 0,
  sampleColors: readonly ParsableManimColor[] = [...names.values()],
): RandomColorGeneratorObject {
  return new RandomColorGeneratorObject(
    seed,
    sampleColors.map((c) => ManimColor(c).toHex()),
  );
}
export type RandomColorGenerator = RandomColorGeneratorObject;

/** A colour of the CE palette, as `"#RRGGBB"`. The generator starts with seed 0 for each chapter, as
 * `RandomColorGenerator()`: a chapter gets the same colours in each run. */
export function randomColor(): Color {
  const colors = [...names.values()];
  return ManimColor(colors[Math.floor(runRandom() * colors.length)] ?? WHITE).toHex();
}
/** `randomColor()` mixed half with white. */
export function randomBrightColor(): Color {
  return engine().colorMix(randomColor(), WHITE, 0.5);
}
