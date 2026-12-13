// Manim CE's groups, points, frames, trackers and debug helpers that the engine draws with its
// own shapes: Group, VDict, VectorizedPoint, CurvesAsSubmobjects, ScreenRectangle,
// FullScreenRectangle, ComplexValueTracker, Variable, printFamily and indexLabels.
import {
  type AnimationOptions,
  type DecimalNumberMobject,
  type Mobjects,
  type MobjectAttributes,
  type StyleOptions,
  Animation,
  BLACK,
  DecimalNumber,
  FRAME_HEIGHT,
  Integer,
  MathTex,
  Mobject,
  ORIGIN,
  RIGHT,
  LEFT,
  polyline,
  Tex,
  VGroup,
  ValueTracker,
  raw,
  wrong,
} from "./engine.ts";
import type { Color, Point } from "./generated/interfaces/aula-engine-types.js";
import { AnimationGroup } from "./animations.ts";
import { Rectangle } from "./geometry.ts";
import { engine } from "./load.ts";
import type { Mobject as RawMobject } from "./generated/interfaces/aula-engine-engine.js";

/** Manim's `Group`: any mobjects as one. aula draws every mobject as vectors, so it is a VGroup. */
export function Group(...mobjects: Mobjects[]): Mobject {
  return VGroup(...mobjects);
}

/** A key of a VDict. */
export type VDictKey = string | number;
/** The entries of a VDict: an object, or `[key, mobject]` pairs. */
export type VDictEntries = Readonly<Record<string, Mobject>> | Iterable<readonly [VDictKey, Mobject]>;

function entriesOf(m: VDictEntries): (readonly [VDictKey, Mobject])[] {
  return Symbol.iterator in m ? [...m] : Object.entries(m);
}

/** True for a Mobject or an array of them (not VDict entries). */
function isMobjects(v: Mobjects | VDictEntries): v is Mobjects {
  return v instanceof Mobject || (Array.isArray(v) && v.every((x) => x instanceof Mobject));
}

/** A VGroup whose submobjects have keys: Manim's `VDict`. `get(key)` is Manim's `vdict[key]`. */
export class VDictMobject extends Mobject {
  /** The submobject of each key (Manim `submob_dict`). */
  readonly submobDict: Map<VDictKey, Mobject> = new Map();
  showKeys = false;

  /** Adds each entry (Manim `add`); a Mobject is added as a plain submobject. */
  override add(...mappingOrIterable: (Mobjects | VDictEntries)[]): this {
    for (const item of mappingOrIterable) {
      if (isMobjects(item)) super.add(item);
      else for (const [key, value] of entriesOf(item)) this.addKeyValuePair(key, value);
    }
    return this;
  }
  /** Removes the submobject of `key` (Manim `remove(key)`). A key that is not there is an error. */
  override remove(...key: (Mobjects | VDictKey)[]): this {
    for (const k of key) {
      if (typeof k !== "string" && typeof k !== "number") {
        super.remove(k);
        continue;
      }
      const value = this.submobDict.get(k);
      if (value == null) wrong("VDict.remove", `the key ${JSON.stringify(k)} is not in the VDict`);
      super.remove(value);
      this.submobDict.delete(k);
    }
    return this;
  }
  /** The submobject of `key`, or undefined (Manim `vdict[key]`). */
  get(key: VDictKey): Mobject | undefined | null {
    return this.submobDict.get(key);
  }
  /** `set(key, value)` replaces the submobject of `key` (Manim `vdict[key] = value`).
   * `set(attributes)` is `Mobject.set`. */
  override set(keyOrAttributes: VDictKey | MobjectAttributes, value?: Mobject | null | undefined): this {
    if (typeof keyOrAttributes === "object") return super.set(keyOrAttributes);
    if (value == null) return wrong("VDict.set", "give the value of the key");
    if (this.submobDict.has(keyOrAttributes)) this.remove(keyOrAttributes);
    return this.addKeyValuePair(keyOrAttributes, value);
  }
  has(key: VDictKey): boolean {
    return this.submobDict.has(key);
  }
  /** The values (Manim `get_all_submobjects`). */
  getAllSubmobjects(): Mobject[] {
    return [...this.submobDict.values()];
  }
  /** Adds `value` with `key`. With `showKeys`, a `Tex` of the key goes to its left. */
  addKeyValuePair(key: VDictKey, value: Mobject): this {
    if (this.showKeys) value.add(Tex(String(key)).nextTo(value, LEFT));
    this.submobDict.set(key, value);
    super.add(value);
    return this;
  }
  override copy(): VDictMobject {
    const c = new VDictMobject(raw(this).copy());
    c.showKeys = this.showKeys;
    const children = c.submobjects;
    [...this.submobDict.keys()].forEach((k, i) => {
      const child = children[i];
      if (child != null) c.submobDict.set(k, child);
    });
    return c;
  }
}

/** Manim's `VDict(mappingOrIterable, { showKeys })`: `VDict({ a: square, b: circle })`. */
export function VDict(
  mappingOrIterable: VDictEntries = {},
  opts: { showKeys?: boolean | null | undefined } = {},
): VDictMobject {
  const d = new VDictMobject(engine.vGroup([]));
  d.showKeys = opts.showKeys ?? false;
  return d.add(mappingOrIterable);
}

/** One point with a small artificial size: Manim's `VectorizedPoint`. */
export class VectorizedPointMobject extends Mobject {
  artificialWidth = 0.01;
  artificialHeight = 0.01;

  override get width(): number {
    return this.artificialWidth;
  }
  override set width(value: number) {
    this.scaleToFitWidth(value);
  }
  override get height(): number {
    return this.artificialHeight;
  }
  override set height(value: number) {
    this.scaleToFitHeight(value);
  }
  /** The point (Manim `get_location`). */
  getLocation(): Point {
    return this.getPoints()[0] ?? this.getCenter();
  }
  /** Moves the point to `newLoc` (Manim `set_location`). */
  setLocation(newLoc: Point): this {
    return this.setPoints([newLoc]);
  }
  override copy(): VectorizedPointMobject {
    const c = new VectorizedPointMobject(raw(this).copy());
    c.artificialWidth = this.artificialWidth;
    c.artificialHeight = this.artificialHeight;
    return c;
  }
}

/** The options of VectorizedPoint (Manim's keyword arguments). */
export interface VectorizedPointOptions extends StyleOptions {
  artificialWidth?: number | null | undefined;
  artificialHeight?: number | null | undefined;
}

/** An invisible point (Manim `VectorizedPoint`): black, no fill, no stroke. */
export function VectorizedPoint(location: Point = ORIGIN, opts: VectorizedPointOptions = {}): VectorizedPointMobject {
  const {
    artificialWidth: artificialWidthValue = 0.01,
    artificialHeight: artificialHeightValue = 0.01,
    color: colorValue = BLACK,
    fillOpacity: fillOpacityValue = 0,
    strokeWidth: strokeWidthValue = 0,
    ...style
  } = opts;
  const artificialWidth = artificialWidthValue ?? 0.01;
  const artificialHeight = artificialHeightValue ?? 0.01;
  const color = colorValue ?? BLACK;
  const fillOpacity = fillOpacityValue ?? 0;
  const strokeWidth = strokeWidthValue ?? 0;
  const p = new VectorizedPointMobject(raw(polyline(location, location)));
  p.artificialWidth = artificialWidth;
  p.artificialHeight = artificialHeight;
  p.setLocation(location).setColor(color);
  p.setFill(style.fillColor ?? color, { opacity: fillOpacity });
  p.setStroke(style.strokeColor ?? color, { width: strokeWidth, opacity: style.strokeOpacity ?? 1 });
  return p;
}

/** Each curve of a path as a submobject: Manim's `CurvesAsSubmobjects`. */
export class CurvesAsSubmobjectsMobject extends Mobject {
  /** The point at `alpha` of the total arc length of the curves (Manim `point_from_proportion`). */
  override pointFromProportion(alpha: number): Point {
    if (alpha < 0 || alpha > 1) wrong("pointFromProportion", `alpha ${String(alpha)} is not between 0 and 1`);
    const parts = this.submobjects.filter((p) => p.hasPoints());
    const last = parts.at(-1);
    if (last == null) return wrong("pointFromProportion", "the CurvesAsSubmobjects has no curves");
    if (alpha === 1) return last.getEnd();
    const lengths = parts.map(arcLength);
    const target = alpha * lengths.reduce((a, b) => a + b, 0);
    let run = 0;
    for (const [i, part] of parts.entries()) {
      const l = lengths[i] ?? 0;
      if (run + l >= target) return part.pointFromProportion(l === 0 ? 0 : (target - run) / l);
      run += l;
    }
    return last.getEnd();
  }
  override copy(): CurvesAsSubmobjectsMobject {
    return new CurvesAsSubmobjectsMobject(raw(this).copy());
  }
}

/** The arc length of the own path, from 32 samples of each curve. */
function arcLength(m: Mobject): number {
  let total = 0;
  for (const [a, h1, h2, b] of m.getCubicBezierTuples()) {
    let prev = a;
    for (let i = 1; i <= 32; i++) {
      const t = i / 32;
      const u = 1 - t;
      const p: Point = [
        u * u * u * a[0] + 3 * u * u * t * h1[0] + 3 * u * t * t * h2[0] + t * t * t * b[0],
        u * u * u * a[1] + 3 * u * u * t * h1[1] + 3 * u * t * t * h2[1] + t * t * t * b[1],
      ];
      total += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
      prev = p;
    }
  }
  return total;
}

/** One submobject for each cubic curve of `vmobject`, in its style (Manim `CurvesAsSubmobjects`). */
export function CurvesAsSubmobjects(vmobject: Mobject): CurvesAsSubmobjectsMobject {
  const group = new CurvesAsSubmobjectsMobject(engine.vGroup([]));
  for (const tuple of vmobject.getCubicBezierTuples()) {
    const part = polyline(tuple[0], tuple[3]).setPoints(tuple);
    part.setFill(vmobject.getFillColor(), { opacity: vmobject.getFillOpacity() });
    part.setStroke(vmobject.getStrokeColor(), {
      width: vmobject.getStrokeWidth(),
      opacity: vmobject.getStrokeOpacity(),
    });
    group.add(part);
  }
  return group;
}

/** A rectangle with the shape of the screen: Manim's `ScreenRectangle`. */
export class ScreenRectangleMobject extends Mobject {
  /** The width over the height; setting it stretches the width. */
  get aspectRatio(): number {
    return this.width / this.height;
  }
  set aspectRatio(value: number) {
    this.stretchToFitWidth(value * this.height);
  }
  override copy(): ScreenRectangleMobject {
    return new ScreenRectangleMobject(raw(this).copy());
  }
}

/** Manim's `ScreenRectangle({ aspectRatio, height })`: 16:9 and 4 high by default. */
export function ScreenRectangle(
  opts: StyleOptions & { aspectRatio?: number | null | undefined; height?: number | null | undefined } = {},
): ScreenRectangleMobject {
  const { aspectRatio: aspectRatioValue = 16 / 9, height: heightValue = 4, ...style } = opts;
  const aspectRatio = aspectRatioValue ?? 16 / 9;
  const height = heightValue ?? 4;
  return new ScreenRectangleMobject(raw(Rectangle({ width: aspectRatio * height, height, ...style })));
}

/** A ScreenRectangle as high as the frame: Manim's `FullScreenRectangle`. */
export function FullScreenRectangle(
  opts: StyleOptions & { aspectRatio?: number | null | undefined } = {},
): ScreenRectangleMobject {
  const r = ScreenRectangle(opts);
  r.height = FRAME_HEIGHT;
  return r;
}

/** A complex number as `[re, im]`. */
export type ComplexValue = readonly [number, number];

/** A complex number that animations change (Manim `ComplexValueTracker`), as `[re, im]`. */
export class ComplexValueTrackerObject {
  readonly #re: ValueTracker;
  readonly #im: ValueTracker;

  constructor(value: ComplexValue | number) {
    const [re, im] = typeof value === "number" ? [value, 0] : value;
    this.#re = ValueTracker(re);
    this.#im = ValueTracker(im);
  }
  getValue(): [number, number] {
    return [this.#re.getValue(), this.#im.getValue()];
  }
  setValue(value: ComplexValue | number): this {
    const [re, im] = typeof value === "number" ? [value, 0] : value;
    this.#re.setValue(re);
    this.#im.setValue(im);
    return this;
  }
  incrementValue(dValue: ComplexValue | number): this {
    const [re, im] = typeof dValue === "number" ? [dValue, 0] : dValue;
    const [a, b] = this.getValue();
    return this.setValue([a + re, b + im]);
  }
  /** `tracker.animate.setValue(z)` and `incrementValue(dz)`, or with the animation options first. */
  get animate(): ComplexTrackerBuilder {
    let options: AnimationOptions = {};
    const both = (re: Animation, im: Animation): Animation => AnimationGroup(re, im, options);
    const methods: ComplexTrackerMethods = {
      setValue: (value) => {
        const [re, im] = typeof value === "number" ? [value, 0] : value;
        return both(this.#re.animate.setValue(re), this.#im.animate.setValue(im));
      },
      incrementValue: (d) => {
        const [re, im] = typeof d === "number" ? [d, 0] : d;
        return both(this.#re.animate.incrementValue(re), this.#im.animate.incrementValue(im));
      },
    };
    const call = (opts: AnimationOptions): ComplexTrackerMethods => {
      options = opts;
      return methods;
    };
    return Object.assign(call, methods);
  }
}

interface ComplexTrackerMethods {
  setValue(value: ComplexValue | number): Animation;
  incrementValue(dValue: ComplexValue | number): Animation;
}
/** `tracker.animate` of a ComplexValueTracker. */
export type ComplexTrackerBuilder = ComplexTrackerMethods & ((opts: AnimationOptions) => ComplexTrackerMethods);

/** Manim's `ComplexValueTracker(value)`, with `[re, im]` for a complex number. */
export function ComplexValueTracker(value: ComplexValue | number = 0): ComplexValueTrackerObject {
  return new ComplexValueTrackerObject(value);
}

/** A label, `=` and a number that follows a tracker: Manim's `Variable`. */
export class VariableMobject extends Mobject {
  /** The label with its `=` (Manim `label`). */
  readonly label: Mobject;
  /** The number (Manim `value`). */
  readonly value: DecimalNumberMobject;
  /** The tracker that the number follows (Manim `tracker`). */
  readonly tracker: ValueTracker;

  constructor(handle: RawMobject, label: Mobject, value: DecimalNumberMobject, tracker: ValueTracker) {
    super(handle);
    this.label = label;
    this.value = value;
    this.tracker = tracker;
  }
}

/** Manim's `Variable(var, label, { varType, numDecimalPlaces })`: a string label is a `MathTex`.
 * Change `variable.tracker` to change the number. */
export function Variable(
  variable: number,
  label: string | Mobject,
  opts: {
    varType?: typeof DecimalNumber | typeof Integer | null | undefined;
    numDecimalPlaces?: number | null | undefined;
  } = {},
): VariableMobject {
  const { varType: varTypeValue = DecimalNumber, numDecimalPlaces: numDecimalPlacesValue = 2 } = opts;
  const varType = varTypeValue ?? DecimalNumber;
  const numDecimalPlaces = numDecimalPlacesValue ?? 2;
  const labelMob = typeof label === "string" ? MathTex(label) : label;
  labelMob.add(MathTex("=").nextTo(labelMob, RIGHT));
  const tracker = ValueTracker(variable);
  const value =
    varType === Integer ? Integer(tracker.getValue()) : DecimalNumber(tracker.getValue(), { numDecimalPlaces });
  value.addUpdater((v) => v.setValue(tracker.getValue())).nextTo(labelMob, RIGHT);
  return new VariableMobject(engine.vGroup([raw(labelMob), raw(value)]), labelMob, value, tracker);
}

/** The tree of `mobject`, one line for each node, indented by depth (Manim `print_family`).
 * aula returns the text: print it with `console.log`. */
export function printFamily(mobject: Mobject, nTabs = 0): string {
  const name = mobject.constructor.name;
  const own = `${"\t".repeat(nTabs)} ${name} ${String(raw(mobject).id())}`;
  return [own, ...mobject.submobjects.map((s) => printFamily(s, nTabs + 1))].join("\n");
}

/** An `Integer` on each submobject, with its index (Manim `index_labels`). Each label is a
 * VGroup of an outline in `backgroundStrokeColor` and the Integer. */
export function indexLabels(
  mobject: Mobject,
  opts: {
    labelHeight?: number | null | undefined;
    backgroundStrokeWidth?: number | null | undefined;
    backgroundStrokeColor?: Color | null | undefined;
    color?: Color | null | undefined;
    fontSize?: number | null | undefined;
  } = {},
): Mobject {
  const {
    labelHeight: labelHeightValue = 0.15,
    backgroundStrokeWidth: backgroundStrokeWidthValue = 5,
    backgroundStrokeColor: backgroundStrokeColorValue = BLACK,
    ...rest
  } = opts;
  const labelHeight = labelHeightValue ?? 0.15;
  const backgroundStrokeWidth = backgroundStrokeWidthValue ?? 5;
  const backgroundStrokeColor = backgroundStrokeColorValue ?? BLACK;
  const labels = mobject.submobjects.map((submob, n) => {
    const label = Integer(n, rest);
    label.height = labelHeight;
    label.moveTo(submob);
    const outline = label.copy().setStroke(backgroundStrokeColor, { width: backgroundStrokeWidth });
    return VGroup(outline, label);
  });
  return VGroup(labels);
}
