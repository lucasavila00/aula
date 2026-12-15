// Manim CE's colour functions (manim/utils/color/core.py): `ManimColor`, `HSV` and the
// conversions. A colour that a shape takes is a `"#RRGGBB"` string; a ManimColor gives one with
// `toHex()`. The conversions that CE gives as a ManimColor give the string here, so that they go
// straight into a `color` option.
import * as palette from "./colors-palette.ts";
import { BLACK, PURE_YELLOW, WHITE, YELLOW } from "./engine.ts";
import type { Color } from "aula-engine";
import { fault } from "aula-engine";

/** Red, green and blue from 0 to 1. */
type Rgb = readonly [number, number, number];
/** Red, green, blue and alpha from 0 to 1. */
/** `[r, g, b, a]`, each from 0 to 1. */
export type Rgba = readonly [number, number, number, number];

/** What `ManimColor` parses (Manim `ParsableManimColor`): `"#RRGGBB"`, `"#RGB"`, `"#RRGGBBAA"`,
 * `"0xRRGGBB"`, a palette name such as `"blue_c"`, an integer `0xRRGGBB`, `[r, g, b]` or
 * `[r, g, b, a]` (from 0 to 1 when no number is above 1, else from 0 to 255), or a ManimColor. */
export type ParsableManimColor = string | number | readonly number[] | ManimColorObject;

const HEX = /(?<=#|0x)[A-F0-9]{3,8}/i;

/** The palette names of `ManimColor("name")`: the CE palette, upper case. */
const names = new Map<string, Color>([
  ...Object.entries(palette).flatMap(([k, v]) => (typeof v === "string" ? [[k, v] as const] : [])),
  ["WHITE", WHITE],
  ["BLACK", BLACK],
  ["YELLOW", YELLOW],
  ["PURE_YELLOW", PURE_YELLOW],
]);

function fromHex(hex: string, alpha: number): Rgba {
  let h = hex.length === 3 || hex.length === 4 ? hex.replace(/./g, "$&$&") : hex;
  let a = alpha;
  if (h.length === 6) h += "FF";
  else if (h.length === 8) a = (Number.parseInt(h, 16) & 255) / 255;
  else return fault(`ManimColor: ${JSON.stringify(hex)} is not a hex colour`, "give 6 or 8 hex digits after # or 0x");
  const v = Number.parseInt(h, 16);
  return [((v >>> 24) & 255) / 255, ((v >>> 16) & 255) / 255, ((v >>> 8) & 255) / 255, a];
}

function parse(value: ParsableManimColor | undefined | null, alpha: number): Rgba {
  if (value == null) return [0, 0, 0, alpha];
  if (value instanceof ManimColorObject) return value.toRgba();
  if (typeof value === "number")
    return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255, alpha];
  if (typeof value === "string") {
    const hex = HEX.exec(value)?.[0];
    if (hex != null) return fromHex(hex, alpha);
    const named = names.get(value.toUpperCase());
    if (named == null) return fault(`ManimColor: no colour is named ${JSON.stringify(value)}`);
    return fromHex(named.slice(1), alpha);
  }
  if (value.length !== 3 && value.length !== 4) {
    return fault(`ManimColor: a list of numbers must have 3 or 4 numbers; got ${String(value.length)}`);
  }
  const floats = value.every((x) => x <= 1);
  const scaled = floats ? [...value] : value.map((x) => x / 255);
  return [scaled[0] ?? 0, scaled[1] ?? 0, scaled[2] ?? 0, value.length === 4 ? (scaled[3] ?? 1) : alpha];
}

function hex2(x: number): string {
  return Math.trunc(x * 255)
    .toString(16)
    .toUpperCase()
    .padStart(2, "0");
}

/** Python's `colorsys.rgb_to_hsv`. */
function rgbToHsv([r, g, b]: Rgb): Rgb {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === min) return [0, 0, max];
  const d = max - min;
  const rc = (max - r) / d;
  const gc = (max - g) / d;
  const bc = (max - b) / d;
  const h = r === max ? bc - gc : g === max ? 2 + rc - bc : 4 + gc - rc;
  return [(((h / 6) % 1) + 1) % 1, d / max, max];
}

/** Python's `colorsys.hsv_to_rgb`. */
function hsvToRgb([h, s, v]: Rgb): Rgb {
  if (s === 0) return [v, v, v];
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - s * f);
  const t = v * (1 - s * (1 - f));
  const all: Rgb[] = [
    [v, t, p],
    [q, v, p],
    [p, v, t],
    [p, q, v],
    [t, p, v],
    [v, p, q],
  ];
  return all[((i % 6) + 6) % 6] ?? [v, t, p];
}

/** Python's `colorsys.rgb_to_hls`, as `[h, s, l]` (Manim's HSL order). */
function rgbToHsl([r, g, b]: Rgb): Rgb {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (min + max) / 2;
  if (min === max) return [0, 0, l];
  const s = l <= 0.5 ? (max - min) / (max + min) : (max - min) / (2 - max - min);
  const [h] = rgbToHsv([r, g, b]);
  return [h, s, l];
}

/** Python's `colorsys.hls_to_rgb`, from `[h, s, l]`. */
function hslToRgb([h, s, l]: Rgb): Rgb {
  if (s === 0) return [l, l, l];
  const m2 = l <= 0.5 ? l * (1 + s) : l + s - l * s;
  const m1 = 2 * l - m2;
  const v = (hue: number): number => {
    const x = ((hue % 1) + 1) % 1;
    if (x < 1 / 6) return m1 + (m2 - m1) * x * 6;
    if (x < 0.5) return m2;
    if (x < 2 / 3) return m1 + (m2 - m1) * (2 / 3 - x) * 6;
    return m1;
  };
  return [v(h + 1 / 3), v(h), v(h - 1 / 3)];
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
    const [r, g, b, a] = this.toRgba();
    return `#${hex2(r)}${hex2(g)}${hex2(b)}${withAlpha ? hex2(a) : ""}`;
  }
  toHsv(): [number, number, number] {
    return [...rgbToHsv(this.toRgb())];
  }
  toHsl(): [number, number, number] {
    return [...rgbToHsl(this.toRgb())];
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
  new ManimColorObject([...hsvToRgb(hsv), alpha]);
ManimColor.fromHsl = (hsl: readonly [number, number, number], alpha = 1): ManimColorObject =>
  new ManimColorObject([...hslToRgb(hsl), alpha]);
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
    this.#hsv = [...rgbToHsv([r, g, b])];
  }
  override toRgba(): [number, number, number, number] {
    return [...hsvToRgb(this.#hsv), super.toRgba()[3]];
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
    return new HSVObject([...hsvToRgb([h, s, v]), a]);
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
  if (lengthOfOutput === 0) return [];
  const colors = referenceColors.map((c) => ManimColor(c));
  const first = colors[0];
  if (first == null) return fault("colorGradient: give 1 or more reference colours; got 0");
  if (colors.length === 1) return Array.from({ length: lengthOfOutput }, () => first.toHex());
  const rgbs = colors.map((c) => c.toRgb());
  const n = colors.length;
  return Array.from({ length: lengthOfOutput }, (_, k) => {
    const x = lengthOfOutput === 1 ? 0 : ((n - 1) * k) / (lengthOfOutput - 1);
    const last = k === lengthOfOutput - 1;
    const i = last ? n - 2 : Math.trunc(x);
    const alpha = last ? 1 : x % 1;
    const p = rgbs[i] ?? [0, 0, 0];
    const q = rgbs[i + 1] ?? p;
    return rgbToColor(p.map((v, j) => v * (1 - alpha) + (q[j] ?? 0) * alpha));
  });
}
/** The colour `alpha` of the way from `color1` to `color2`, as `"#RRGGBB"`. */
export function interpolateColor(color1: ParsableManimColor, color2: ParsableManimColor, alpha: number): Color {
  return ManimColor(color1).interpolate(ManimColor(color2), alpha).toHex();
}
/** The mean of the red, green and blue of the colours, as `"#RRGGBB"`. */
export function averageColor(...colors: ParsableManimColor[]): Color {
  const rgbs = colors.map(colorToRgb);
  const mean = [0, 1, 2].map((i) => rgbs.reduce((sum, c) => sum + (c[i] ?? 0), 0) / rgbs.length);
  return rgbToColor(mean);
}

/** A seeded generator: mulberry32. */
function generator(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Picks colours from a list (Manim `RandomColorGenerator`). The same seed gives the same
 * colours; with no seed, the seed is 0, so each build of a video has the same colours. */
export class RandomColorGeneratorObject {
  readonly #random: () => number;
  readonly #colors: readonly Color[];

  constructor(seed: number, colors: readonly Color[]) {
    this.#random = generator(seed);
    this.#colors = colors;
  }
  /** The next colour, as `"#RRGGBB"`. An arrow property, so it stays bound to this generator
   * when it is handed out bare (`randomColor` below): a method would lose its private fields. */
  readonly next = (): Color => this.#colors[Math.floor(this.#random() * this.#colors.length)] ?? WHITE;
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

const randoms = RandomColorGenerator();

/** A colour of the CE palette, as `"#RRGGBB"`, from one generator with seed 0. */
export const randomColor = randoms.next;
/** `randomColor()` mixed half with white. */
export function randomBrightColor(): Color {
  const rgb = colorToRgb(randomColor());
  return rgbToColor(rgb.map((v) => 0.5 * (v + 1)));
}
