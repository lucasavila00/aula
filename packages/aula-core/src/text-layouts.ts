// Manim CE's text layouts over `Text` and `Tex`: Paragraph, MarkupText, BulletedList, Title and
// SingleStringMathTex.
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
import type { Color } from "./generated/interfaces/aula-engine-types.js";
import { Line } from "./geometry.ts";
import { engine } from "./load.ts";
import type { Mobject as RawMobject } from "./generated/interfaces/aula-engine-engine.js";

/** Lines of text, each one a submobject of its glyphs: Manim's `Paragraph`. */
export class ParagraphMobject extends Mobject {
  /** The alignment of each line: `"left"`, `"center"`, `"right"` or undefined. */
  readonly linesAlignments: (string | undefined | null)[];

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
    engine.vGroup(groups.map(raw)),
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

const ENTITIES: Readonly<Record<string, string>> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

/** The tags that MarkupText takes. */
const TAGS = new Set(["b", "i", "span", "gradient"]);

interface Markup {
  text: string;
  t2c: [string, Color][];
  t2w: [string, string][];
  t2s: [string, string][];
  t2g: [string, Color[]][];
}

function markupColor(value: string): Color {
  if (/^#[0-9a-fA-F]{6}$/.test(value)) return value.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(value)) {
    return `#${Array.from(value.slice(1))
      .map((c) => c + c)
      .join("")}`.toUpperCase();
  }
  return wrong("MarkupText", `the colour ${JSON.stringify(value)} is not a hex colour`, "write it as #RRGGBB");
}

/** The plain text of Pango markup, with the keys of its tags as slices `"[start:end]"`. */
function parseMarkup(markup: string): Markup {
  const out: Markup = { text: "", t2c: [], t2w: [], t2s: [], t2g: [] };
  let length = 0;
  const open: { tag: string; attrs: Record<string, string>; start: number; slot: number }[] = [];
  const slots: (() => void)[] = [];
  const token = /<(\/?)([a-zA-Z]+)([^>]*)>|&(\w+);|[^<&]+|[<&]/g;
  for (const m of markup.matchAll(token)) {
    const [whole, close, tag, attrText, entity] = m;
    if (tag != null) {
      const name = tag.toLowerCase();
      if (!TAGS.has(name)) {
        wrong("MarkupText", `the tag <${name}> is not available`, "use <b>, <i>, <span> or <gradient>");
      }
      if (close === "/") {
        const top = open.pop();
        if (top?.tag !== name) wrong("MarkupText", `</${name}> closes no open <${name}>`);
        const key = `[${String(top.start)}:${String(length)}]`;
        const { attrs } = top;
        slots[top.slot] = (): void => {
          if (name === "b") out.t2w.push([key, "BOLD"]);
          if (name === "i") out.t2s.push([key, "ITALIC"]);
          if (name === "gradient") out.t2g.push([key, [markupColor(attrs.from ?? ""), markupColor(attrs.to ?? "")]]);
          if (name === "span") {
            const color = attrs.foreground ?? attrs.fgcolor ?? attrs.color;
            if (color != null) out.t2c.push([key, markupColor(color)]);
            const weight = attrs.weight ?? attrs.font_weight;
            if (weight != null) out.t2w.push([key, weight.toUpperCase()]);
            const style = attrs.style ?? attrs.font_style;
            if (style != null) out.t2s.push([key, style.toUpperCase()]);
          }
        };
      } else {
        const attrs: Record<string, string> = {};
        for (const a of (attrText ?? "").matchAll(/(\w+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
          attrs[a[1] ?? ""] = a[2] ?? a[3] ?? "";
        }
        open.push({ tag: name, attrs, start: length, slot: slots.length });
        slots.push(() => undefined);
      }
      continue;
    }
    const chunk = entity == null ? whole : (ENTITIES[entity] ?? wrong("MarkupText", `unknown entity &${entity};`));
    out.text += chunk;
    length += Array.from(chunk).length;
  }
  const unclosed = open.at(-1);
  if (unclosed != null) wrong("MarkupText", `<${unclosed.tag}> is not closed`);
  for (const f of slots) f();
  return out;
}

/** Text with Pango markup (Manim `MarkupText`): `<b>`, `<i>`, `<span foreground="#…" weight="…"
 * style="…">` and Manim's `<gradient from="#…" to="#…">`. Its options are those of `Text`. */
export function MarkupText(text: string, opts: TextOptions = {}): Mobject {
  const m = parseMarkup(text);
  return Text(m.text, {
    ...opts,
    t2c: Object.fromEntries(m.t2c),
    t2w: Object.fromEntries(m.t2w),
    t2s: Object.fromEntries(m.t2s),
    t2g: Object.fromEntries(m.t2g),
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
