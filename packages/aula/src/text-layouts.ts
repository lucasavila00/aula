// Manim CE's text layouts over `Text` and `Tex`: Paragraph, MarkupText, BulletedList, Title and
// SingleStringMathTex.
import { engine, runEngine } from "./run-engine.ts";
import {
  type TexOptions,
  type TextOptions,
  DOWN,
  FRAME_WIDTH,
  LEFT,
  MED_LARGE_BUFF,
  MED_SMALL_BUFF,
  MathTex,
  MathTexMobject,
  Mobject,
  ORIGIN,
  RIGHT,
  SMALL_BUFF,
  Tex,
  Text,
  UP,
  VGroup,
  raw,
  split,
  withIsolatedOf,
  wrong,
} from "./engine.ts";
import { AulaError, type Color, type Mobject as RawMobject, engineCall } from "aula-engine";
import { Line } from "./geometry.ts";

/** Lines of text, each one a submobject of its glyphs: Manim's `Paragraph`. */
export class ParagraphMobject extends Mobject {
  /** The alignment of each line: `"left"`, `"center"`, `"right"` or undefined. */
  readonly linesAlignments: (string | undefined | null)[];

  /** @internal */
  constructor(handle: RawMobject, alignments: (string | undefined | null)[]) {
    super(handle);
    this.linesAlignments = alignments;
  }
  /** The lines (Manim `chars`): line `i` is a VGroup of its glyphs. */
  get chars(): Mobject {
    return VGroup(this.submobjects);
  }
  override copy(): ParagraphMobject {
    return new ParagraphMobject(raw(this).copy(), [...this.linesAlignments]);
  }
}

/** Manim's `Paragraph(...text, { lineSpacing, alignment })`: each argument is a line, with the
 * options of `Text`. `alignment` is `"left"`, `"center"` or `"right"`. */
export function Paragraph(
  ...args: (string | (TextOptions & { alignment?: string | null | undefined }))[]
): ParagraphMobject {
  const [lines, o = {}] = split<string, TextOptions & { alignment?: string | null | undefined }>(args);
  const { alignment, ...textOptions } = o ?? {};
  if (alignment != null && !["left", "center", "right"].includes(alignment)) {
    wrong("Paragraph", `alignment must be "left", "center" or "right"; got ${JSON.stringify(alignment)}`);
  }
  const text = lines.join("\n");
  const glyphs = Text(text, textOptions).submobjects;
  // The glyphs of each line, as the shaper gives them: a font may draw a character with no
  // glyph, or two characters with one.
  const { t2c: _c, t2s: _s, t2w: _w, t2g: _g, gradient: _gradient, ...face } = textOptions;
  let next = 0;
  const groups = text.split("\n").map((line) => {
    const count = line.trim() === "" ? 0 : Text(line, face).submobjects.length;
    const group = VGroup(glyphs.slice(next, next + count));
    next += count;
    return group;
  });
  const p = new ParagraphMobject(
    engine().vGroup(groups.map(raw)),
    groups.map(() => alignment),
  );
  p.moveTo(ORIGIN);
  if (alignment != null) {
    const [x0, x1, cx] = [p.left(), p.right(), p.getX()];
    for (const g of groups) {
      if (!g.hasPoints() && g.length === 0) continue;
      if (alignment === "center") g.setX(cx);
      else if (alignment === "left") g.shift([x0 - g.left(), 0]);
      else g.shift([x1 - g.right(), 0]);
    }
  }
  return p;
}

/** Text with Pango markup (Manim `MarkupText`): `<b>`, `<i>`, `<span foreground="#…" weight="…"
 * style="…">` and Manim's `<gradient from="#…" to="#…">`. Its options are those of `Text`. */
export function MarkupText(text: string, opts: TextOptions = {}): Mobject {
  const marked = engineCall(runEngine(), () => engine().markup(text));
  if (marked._tag === "Left") throw new AulaError(marked.left);
  const m = marked.right;
  return Text(m.text, {
    ...opts,
    t2c: Object.fromEntries(m.colors),
    t2w: Object.fromEntries(m.weights),
    t2s: Object.fromEntries(m.slants),
    t2g: Object.fromEntries(m.gradients),
  });
}

/** The options of BulletedList (Manim's keyword arguments) with those of `Tex`. */
export interface BulletedListOptions extends TexOptions {
  buff?: number | null | undefined;
  dotScaleFactor?: number | null | undefined;
  dotBuff?: number | null | undefined;
}

/** A `Tex` list (Manim `BulletedList`): each item is a part with a dot before it, and the parts
 * go down, left-aligned. */
export class BulletedListMobject extends MathTexMobject {
  /** Sets the fill opacity of every part to `opacity`, except the part at the index or with the
   * LaTeX, which is opaque (Manim `fade_all_but`). */
  fadeAllBut(indexOrString: number | string, opacity = 0.5): this {
    const parts = this.submobjects;
    const part = typeof indexOrString === "number" ? parts.at(indexOrString) : this.getPartByTex(indexOrString);
    if (part == null) wrong("fadeAllBut", `no part is ${JSON.stringify(indexOrString)}`);
    for (const other of parts) other.setFill({ opacity: other === part ? 1 : opacity });
    return this;
  }
  override copy(): BulletedListMobject {
    return withIsolatedOf(new BulletedListMobject(raw(this).copy(), this.texStrings, this.texString), this);
  }
}

/** Manim's `BulletedList(...items, { buff, dotScaleFactor, dotBuff })`. */
export function BulletedList(...args: (string | BulletedListOptions)[]): BulletedListMobject {
  const [items, o = {}] = split<string, BulletedListOptions>(args);
  const {
    buff: buffValue = MED_LARGE_BUFF,
    dotScaleFactor: dotScaleFactorValue = 2,
    dotBuff: dotBuffValue = SMALL_BUFF,
    ...tex
  } = o ?? {};
  const buff = buffValue ?? MED_LARGE_BUFF;
  const dotScaleFactor = dotScaleFactorValue ?? 2;
  const dotBuff = dotBuffValue ?? SMALL_BUFF;
  const list = Tex(...items, tex);
  for (const part of list.submobjects) {
    const first = part.submobjects[0] ?? part;
    const dot = MathTex("\\cdot").scale(dotScaleFactor).nextTo(first, LEFT, { buff: dotBuff });
    const glyphs = part.submobjects;
    part.remove(...glyphs);
    part.add(dot, ...glyphs);
  }
  list.arrange(DOWN, { alignedEdge: LEFT, buff });
  return withIsolatedOf(new BulletedListMobject(raw(list).copy(), list.texStrings, list.texString), list);
}

/** The options of Title (Manim's keyword arguments) with those of `Tex`. */
export interface TitleOptions extends TexOptions {
  includeUnderline?: boolean | null | undefined;
  matchUnderlineWidthToText?: boolean | null | undefined;
  underlineBuff?: number | null | undefined;
}

/** A `Tex` at the top edge with a line under it (Manim `Title`). The line is as wide as the
 * frame minus 2, or as the text with `matchUnderlineWidthToText`. */
export function Title(...args: (string | TitleOptions)[]): TitleMobject {
  const [parts, o = {}] = split<string, TitleOptions>(args);
  const {
    includeUnderline: includeUnderlineValue = true,
    matchUnderlineWidthToText: matchUnderlineWidthToTextValue = false,
    underlineBuff: underlineBuffValue = MED_SMALL_BUFF,
    ...tex
  } = o ?? {};
  const includeUnderline = includeUnderlineValue ?? true;
  const matchUnderlineWidthToText = matchUnderlineWidthToTextValue ?? false;
  const underlineBuff = underlineBuffValue ?? MED_SMALL_BUFF;
  const title = Tex(...parts, tex).toEdge(UP);
  if (includeUnderline) {
    const underline = Line(LEFT, RIGHT).nextTo(title, DOWN, { buff: underlineBuff });
    if (matchUnderlineWidthToText) underline.stretchToFitWidth(title.width);
    else underline.width = FRAME_WIDTH - 2;
    title.add(underline);
  }
  return withIsolatedOf(
    new TitleMobject(raw(title).copy(), title.texStrings, title.texString, includeUnderline),
    title,
  );
}

/** A title: Manim's `Title`. */
export class TitleMobject extends MathTexMobject {
  readonly #underlined: boolean;

  /** @internal */
  constructor(handle: RawMobject, texStrings: readonly string[], texString: string, underlined: boolean) {
    super(handle, texStrings, texString);
    this.#underlined = underlined;
  }
  /** The line under the text (Manim `underline`), or undefined without one. */
  get underline(): Mobject | undefined | null {
    return this.#underlined ? this.submobjects.at(-1) : undefined;
  }
  override copy(): TitleMobject {
    return withIsolatedOf(new TitleMobject(raw(this).copy(), this.texStrings, this.texString, this.#underlined), this);
  }
}

/** The options of SingleStringMathTex (Manim's keyword arguments). */
export interface SingleStringMathTexOptions {
  fontSize?: number | null | undefined;
  color?: Color | null | undefined;
  strokeWidth?: number | null | undefined;
  /** Scales the formula to this height. */
  height?: number | null | undefined;
  /** Sorts the glyphs from left to right. */
  organizeLeftToRight?: boolean | null | undefined;
}

/** One LaTeX string in math mode as one part (Manim `SingleStringMathTex`). */
export function SingleStringMathTex(texString: string, opts: SingleStringMathTexOptions = {}): MathTexMobject {
  const {
    strokeWidth: strokeWidthValue = 0,
    height,
    organizeLeftToRight: organizeLeftToRightValue = false,
    fontSize,
    color,
  } = opts;
  const strokeWidth = strokeWidthValue ?? 0;
  const organizeLeftToRight = organizeLeftToRightValue ?? false;
  const f = MathTex(`{{${texString}}}`, {
    ...(fontSize == null ? {} : { fontSize }),
    ...(color == null ? {} : { color }),
  });
  if (strokeWidth !== 0) f.setStroke({ width: strokeWidth });
  if (organizeLeftToRight) {
    for (const part of f.submobjects) {
      const glyphs = part.submobjects.toSorted((a, b) => a.getX() - b.getX());
      part.remove(...glyphs);
      part.add(...glyphs);
    }
  }
  if (height != null) f.scaleToFitHeight(height);
  return f;
}
