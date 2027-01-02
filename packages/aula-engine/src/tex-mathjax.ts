// MathJax (TeX input, SVG output, the lite DOM) for m.MathTex and m.Tex. A module of
// its own, which a run loads at its first formula (tex.ts). It imports no module of aula, only types: the caller
// gives the engine.
// Each `texClient()` has its own MathJax document and its own caches: the module has no state.
//
// MathJax lays out the formula and draws the math glyphs in its TeX font. The text parts
// (`\text`, `\textbf`, `\textit`, `\texttt`, and the text of `m.Tex`) are text: MathJax asks
// the engine for their size, and the engine gives their glyphs, from the font resolver (the body
// role; the mono role for `\texttt`). So a project's fonts draw them, as they draw `m.Text`.
import { LiteElement } from "mathjax-full/js/adaptors/lite/Element.js";
import type { LiteNode } from "mathjax-full/js/adaptors/lite/Element.js";
import { liteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import { HTMLHandler } from "mathjax-full/js/handlers/html/HTMLHandler.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import { SVG } from "mathjax-full/js/output/svg.js";

import type { Either } from "aula-contract/either";
import type { FaceStyle, Glyph, ShapedText } from "./generated/interfaces/aula-engine-engine.js";
import { BaseConfiguration } from "mathjax-full/js/input/tex/base/BaseConfiguration.js";
import { AmsConfiguration } from "mathjax-full/js/input/tex/ams/AmsConfiguration.js";
import { BoldsymbolConfiguration } from "mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration.js";
import { BraketConfiguration } from "mathjax-full/js/input/tex/braket/BraketConfiguration.js";
import { CancelConfiguration } from "mathjax-full/js/input/tex/cancel/CancelConfiguration.js";
import { CasesConfiguration } from "mathjax-full/js/input/tex/cases/CasesConfiguration.js";
import { CenternotConfiguration } from "mathjax-full/js/input/tex/centernot/CenternotConfiguration.js";
import { ExtpfeilConfiguration } from "mathjax-full/js/input/tex/extpfeil/ExtpfeilConfiguration.js";
import { GensymbConfiguration } from "mathjax-full/js/input/tex/gensymb/GensymbConfiguration.js";
import { HtmlConfiguration } from "mathjax-full/js/input/tex/html/HtmlConfiguration.js";
import { MathtoolsConfiguration } from "mathjax-full/js/input/tex/mathtools/MathtoolsConfiguration.js";
import { MhchemConfiguration } from "mathjax-full/js/input/tex/mhchem/MhchemConfiguration.js";
import { NewcommandConfiguration } from "mathjax-full/js/input/tex/newcommand/NewcommandConfiguration.js";
import { PhysicsConfiguration } from "mathjax-full/js/input/tex/physics/PhysicsConfiguration.js";
import { TextMacrosConfiguration } from "mathjax-full/js/input/tex/textmacros/TextMacrosConfiguration.js";
import { UpgreekConfiguration } from "mathjax-full/js/input/tex/upgreek/UpgreekConfiguration.js";

/** The function that draws formulas: its name starts each error. */
type Formula = "MathTex" | "Tex";

/** The TeX packages that MathTex and Tex know. */
const PACKAGES: readonly string[] = [
  BaseConfiguration,
  AmsConfiguration,
  BoldsymbolConfiguration,
  BraketConfiguration,
  CancelConfiguration,
  CasesConfiguration,
  CenternotConfiguration,
  ExtpfeilConfiguration,
  GensymbConfiguration,
  HtmlConfiguration,
  MathtoolsConfiguration,
  MhchemConfiguration,
  NewcommandConfiguration,
  PhysicsConfiguration,
  TextMacrosConfiguration,
  UpgreekConfiguration,
].map((c) => c.name);

/** `[a, b, c, d, e, f]`: `x' = a x + c y + e`, `y' = b x + d y + f`. */
type Affine = [number, number, number, number, number, number];

/** What MathJax needs from aula: the engine's text shaping, and the error of a formula. */
interface TexHost {
  /** The id of the fonts of the engine now. */
  readonly fontsId: () => unknown;
  readonly shapeText: (text: string, face: FaceStyle) => ShapedText;
  /** Throws a aula error with `message` and `hint`: the fix. */
  readonly fault: (message: string, hint: string) => never;
}

/** Converts formulas to glyphs, with its own MathJax document and its own caches (`texClientOf`
 * of tex.ts makes the engine its host). */
export interface MathjaxClient {
  /** The glyphs of each part of a formula of `name`, at `fontSize`, centred later by the engine;
   * `separators[i]` goes after part `i`. Tex reads the parts as text-mode LaTeX, MathTex as math.
   * `host` shapes the text parts. A formula that does not parse throws the error of
   * `host.fault`, which names the part. */
  texGlyphs(
    host: TexHost,
    name: Formula,
    parts: readonly string[],
    separators: readonly string[],
    fontSize: number,
  ): Glyph[][];
}

/** Throws the error of a formula that aula cannot draw, with the fix. */
function fail(host: TexHost, name: Formula, message: string): never {
  return host.fault(
    `${name}: ${message}`,
    "each argument and each {{ }} group must be LaTeX that parses alone (MathJax); colour parts with setColorByTex",
  );
}

/** Manim: at font size 48 one em (10 TeX points) is half a unit. MathJax uses 1000 units per em. */
const UNITS_PER_EM_PER_SIZE = 1 / 96;

/** The font family that MathJax gives the text parts: the mark of text that the engine draws. */
const TEXT_FAMILY = "aula";

/** The face of a text part: bold and italic from `\textbf` and `\textit`, the mono role for
 * `\texttt` (MathJax's family `monospace`). */
function textFace(family: string, bold: boolean, italic: boolean): FaceStyle {
  return {
    role: family.includes("monospace") ? "mono" : "body",
    ...(bold ? { weight: 700 } : {}),
    slant: italic ? "italic" : "upright",
  };
}

/** The shaped text parts, by their fonts, face and text. */
type Shapes = Map<string, ShapedText>;

/** The text part `text` in `face`, shaped by the engine (in ems). A character that the face has
 * no glyph for is an error. */
function shaped(host: TexHost, shapes: Shapes, name: Formula, text: string, face: FaceStyle): ShapedText {
  const key = JSON.stringify([String(host.fontsId()), face, text]);
  const known = shapes.get(key);
  if (known != null) return known;
  const s = host.shapeText(text, face);
  if (s.missing.length > 0) {
    fail(
      host,
      name,
      `the font of the text ${JSON.stringify(text)} has no glyph for ${s.missing.map((c) => JSON.stringify(c)).join(", ")}`,
    );
  }
  shapes.set(key, s);
  return s;
}

/** The message of the first `merror` node under `node`: MathJax draws LaTeX that does not parse
 * as an `merror` node with the message in `data-mjx-error`. */
function errorOf(node: LiteNode): string | undefined | null {
  if (!(node instanceof LiteElement)) return undefined;
  const message = attribute(node, "data-mjx-error");
  if (message != null) return message;
  for (const child of node.children) {
    const found = errorOf(child);
    if (found != null) return found;
  }
  return undefined;
}

function compose(a: Affine, b: Affine): Affine {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

function numbers(s: string): number[] {
  return s
    .trim()
    .split(/[\s,]+/)
    .filter((x) => x !== "")
    .map(Number);
}

/** The SVG `transform` attribute as one map (MathJax writes translate, scale and matrix). */
function transformOf(host: TexHost, formula: Formula, text: string): Affine {
  let m: Affine = [1, 0, 0, 1, 0, 0];
  for (const [, name, args] of text.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const n = numbers(args ?? "");
    const [x = 0, y] = n;
    let step: Affine;
    if (name === "translate") step = [1, 0, 0, 1, x, y ?? 0];
    else if (name === "scale") step = [x, 0, 0, y ?? x, 0, 0];
    else if (name === "matrix" && n.length === 6) step = [x, n[1] ?? 0, n[2] ?? 0, n[3] ?? 0, n[4] ?? 0, n[5] ?? 0];
    else if (name === "rotate") {
      const a = (x * Math.PI) / 180;
      step = [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0];
    } else fail(host, formula, `MathJax wrote a transform that aula cannot read: ${text}`);
    m = compose(m, step);
  }
  return m;
}

function attribute(e: LiteElement, name: string): string | undefined | null {
  const v: unknown = e.attributes[name];
  return typeof v === "string" ? v : typeof v === "number" ? String(v) : undefined;
}

function number(e: LiteElement, name: string): number {
  const v = Number(attribute(e, name) ?? 0);
  return Number.isFinite(v) ? v : 0;
}

function rect(x: number, y: number, w: number, h: number): string {
  return `M${String(x)} ${String(y)}H${String(x + w)}V${String(y + h)}H${String(x)}Z`;
}

/** The glyphs of each part, in the order of the parts. */
function collect(host: TexHost, shapes: Shapes, name: Formula, root: LiteElement, count: number, m: Affine): Glyph[][] {
  const parts: Glyph[][] = Array.from({ length: count }, () => []);
  let last = 0;
  const glyph = (part: number | undefined | null, d: string, at: Affine): void => {
    const i = part ?? last;
    last = i;
    parts[i]?.push({ d, transform: at });
  };
  /** The face of the text parts under a node: from the `style` that MathJax gives the node of a
   * text part (`font-family`, `font-weight`, `font-style`). */
  type Style = { family: string; bold: boolean; italic: boolean };
  const styleOf = (node: LiteElement, outer: Style): Style => {
    const css = attribute(node, "style");
    if (css == null) return outer;
    const get = (key: string): string | undefined | null => new RegExp(`${key}\\s*:\\s*([^;]+)`).exec(css)?.[1]?.trim();
    return {
      family: get("font-family") ?? outer.family,
      bold: (get("font-weight") ?? (outer.bold ? "bold" : "")) === "bold",
      italic: (get("font-style") ?? (outer.italic ? "italic" : "")) === "italic",
    };
  };
  const walk = (
    node: LiteNode,
    outer: Affine,
    part: number | undefined | null,
    nested: boolean,
    style: Style,
  ): void => {
    if (!(node instanceof LiteElement)) return;
    const nodeStyle = styleOf(node, style);
    const own = /\baula-(\d+)\b/.exec(attribute(node, "class") ?? "");
    const p = own == null ? part : Number(own[1]);
    const t = attribute(node, "transform");
    let at = t == null ? outer : compose(outer, transformOf(host, name, t));
    switch (node.kind) {
      case "mjx-container":
      case "g":
        break;
      case "svg": {
        if (!nested) break;
        at = compose(at, [1, 0, 0, 1, number(node, "x"), number(node, "y")]);
        const box = numbers(attribute(node, "viewBox") ?? "");
        const [bx = 0, by = 0, bw = 0, bh = 0] = box;
        const [w, h] = [number(node, "width"), number(node, "height")];
        if (box.length === 4 && bw > 0 && bh > 0 && w > 0 && h > 0) {
          at = compose(at, [w / bw, 0, 0, h / bh, -bx, -by]);
        }
        break;
      }
      case "path": {
        // A space is a path with no data.
        const d = attribute(node, "d") ?? "";
        if (d.trim() !== "") glyph(p, d, at);
        return;
      }
      case "rect": {
        const [x, y, w, h] = [number(node, "x"), number(node, "y"), number(node, "width"), number(node, "height")];
        if (attribute(node, "fill") === "none") {
          // A stroked frame (\boxed): the ring of its stroke, inner edge the other way round.
          const s = number(node, "stroke-width") / 2;
          const inner = `M${String(x + s)} ${String(y + s)}V${String(y + h - s)}H${String(x + w - s)}V${String(y + s)}Z`;
          glyph(p, rect(x - s, y - s, w + 2 * s, h + 2 * s) + inner, at);
        } else glyph(p, rect(x, y, w, h), at);
        return;
      }
      case "line": {
        // A stroked line (\cancel): a thin quadrilateral.
        const [x1, y1, x2, y2] = [number(node, "x1"), number(node, "y1"), number(node, "x2"), number(node, "y2")];
        const length = Math.hypot(x2 - x1, y2 - y1);
        if (length === 0) return;
        const s = number(node, "stroke-width") / 2;
        const [nx, ny] = [(-(y2 - y1) / length) * s, ((x2 - x1) / length) * s];
        const q = [
          [x1 + nx, y1 + ny],
          [x2 + nx, y2 + ny],
          [x2 - nx, y2 - ny],
          [x1 - nx, y1 - ny],
        ];
        glyph(p, `M${q.map(([a = 0, b = 0]) => `${String(a)} ${String(b)}`).join("L")}Z`, at);
        return;
      }
      case "text": {
        const text = node.children.map((c) => ("value" in c ? c.value : "")).join("");
        if (attribute(node, "data-variant") !== "-explicitFont") {
          fail(host, name, `the MathJax TeX font has no glyph for ${JSON.stringify(text)}`);
        }
        // A text part: the engine's glyphs, in ems with y up, at the pen of the node (its
        // `scale(1,-1)` turns MathJax's y-down text back).
        const s = shaped(host, shapes, name, text, textFace(nodeStyle.family, nodeStyle.bold, nodeStyle.italic));
        const em: Affine = [1000, 0, 0, -1000, number(node, "x"), number(node, "y")];
        for (const d of s.glyphs) glyph(p, d, compose(at, em));
        return;
      }
      case "title":
      case "desc":
      case "defs":
        return;
      default:
        fail(host, name, `MathJax drew a <${node.kind}>, which aula cannot draw`);
    }
    for (const child of node.children) walk(child, at, p, nested || node.kind === "svg", nodeStyle);
  };
  walk(root, m, undefined, false, { family: "", bold: false, italic: false });
  return parts;
}

/** A piece of a line of `Tex`: the LaTeX of text or of math, of the part `part`, or of a separator. */
interface TexPiece {
  readonly part: number | undefined | null;
  readonly math: boolean;
  tex: string;
}

/** A line of `Tex`, and the line break after it: `\\`, or `\\[5pt]` with its space. */
interface TexLine {
  readonly pieces: TexPiece[];
  end: string;
}

/** Adds the part `part` of a `Tex` to `lines`. The LaTeX between `$` signs is math. The LaTeX between `$$` signs is display
 * math, on its own line. A `\\` in the text starts a line. A backslash belongs to the one character after it: `\$` is a
 * dollar sign, and `\\$` starts a line and math. */
function readPart(host: TexHost, lines: TexLine[], part: number, s: string): void {
  let line = lines.at(-1) ?? startLine(lines);
  let math: "$" | "$$" | undefined | null;
  let depth = 0;
  const newLine = (end: string): void => {
    if (depth > 0) {
      const hint = "close the } before the \\\\ or the $$, and open it again after: \\textbf{one} \\\\ \\textbf{two}";
      host.fault(`Tex: "${s}" starts a line between { and }`, hint);
    }
    line.end = end;
    line = startLine(lines);
  };
  const add = (tex: string): void => {
    const last = line.pieces.at(-1);
    if (last != null && last.part === part && last.math === (math != null)) last.tex += tex;
    else line.pieces.push({ part, math: math != null, tex });
  };
  const tokens = [...s.matchAll(/\\\\(?:\[[^\]]*\])?|\\?[^]/gu)].map(([token]) => token);
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i] ?? "";
    const double = token === "$" && tokens[i + 1] === "$";
    if (math == null && double) {
      if (line.pieces.length > 0) newLine("\\\\");
      math = "$$";
      i++;
    } else if (math === "$$" && double) {
      math = null;
      newLine("\\\\");
      i++;
    } else if (math !== "$$" && token === "$") math = math == null ? "$" : null;
    else if (math == null && token.startsWith("\\\\")) newLine(token);
    else if (math != null || line.pieces.length > 0 || token.trim() !== "") {
      if (math == null && token === "{") depth++;
      if (math == null && token === "}") depth--;
      add(token);
    }
  }
  if (math == null) return;
  const open = math === "$" ? "an odd number of $ signs" : "a $$ with no $$ after its math";
  host.fault(
    `Tex: "${s}" has ${open}`,
    'write a dollar sign as \\$, which is "\\\\$" in a string; math has a $ on each side',
  );
}

function startLine(lines: TexLine[]): TexLine {
  const line: TexLine = { pieces: [], end: "" };
  lines.push(line);
  return line;
}

/** The LaTeX that MathJax reads for a line of `Tex`: its text goes in `\text{…}`. */
function latexOfLine({ pieces }: TexLine): string {
  const last = pieces.at(-1);
  // TeX draws no space at the end of a line. `\ ` is not such a space.
  if (last?.math === false) last.tex = last.tex.replace(/(?<!\\)\s+$/u, "");
  return pieces
    .map(({ part, math, tex }) => {
      const latex = math ? `{${tex}}` : `\\text{${tex}}`;
      return part == null ? latex : partOf(part, latex);
    })
    .join("");
}

/** The mark of the glyphs of the part `part`, for `collect`. */
const partOf = (part: number, latex: string): string => `\\class{aula-${String(part)}}{${latex}}`;

/** The LaTeX that MathJax reads for the parts of a formula. `separators[i]` goes after part `i`. The lines of a `Tex` are
 * centred, as in Manim. */
function latexOf(host: TexHost, name: Formula, parts: readonly string[], separators: readonly string[]): string {
  if (name === "MathTex") return parts.map((p, i) => partOf(i, p) + (separators[i] ?? "")).join("");
  const lines: TexLine[] = [];
  for (const [i, p] of parts.entries()) {
    readPart(host, lines, i, p);
    const separator = separators[i] ?? "";
    if (separator !== "") lines.at(-1)?.pieces.push({ part: null, math: true, tex: separator });
  }
  if (lines.at(-1)?.pieces.length === 0) lines.pop();
  if (lines.length < 2) return lines.map(latexOfLine).join("");
  const rows = lines.map((line) => `\\displaystyle ${latexOfLine(line)}${line.end}`).join(" ");
  return `\\begin{array}{c} ${rows} \\end{array}`;
}

/** A new client: its MathJax document and its caches. */
export function texClient(): MathjaxClient {
  const shapes: Shapes = new Map();
  const cache = new Map<string, Glyph[][]>();
  /** The formula that MathJax converts now: the size of its text parts comes from its host, and
   * their errors name it. */
  let converting: { host: TexHost; name: Formula } | undefined | null;
  const tex = new TeX({ packages: [...PACKAGES] });
  const svg = new SVG({ fontCache: "none", mtextFont: TEXT_FAMILY });
  // The size of a text part: the engine's, from the font resolver.
  const measure = (text: string, _variant: string, font?: [string, boolean, boolean] | null | undefined): object => {
    if (converting == null) throw new Error("MathJax converts a formula only in texGlyphs");
    const [family = TEXT_FAMILY, italic = false, bold = false] = font ?? [];
    const s = shaped(converting.host, shapes, converting.name, text, textFace(family, bold, italic));
    return { w: s.width, h: s.height, d: s.depth };
  };
  Reflect.set(svg, "measureText", measure);
  const document = new HTMLHandler<LiteNode, unknown, unknown>(liteAdaptor()).create("", {
    InputJax: tex,
    OutputJax: svg,
  });

  /** The root of the SVG of `latex`, or the message of MathJax when it does not parse. */
  function parse(host: TexHost, latex: string, name: Formula): Either<string, LiteElement> {
    converting = { host, name };
    const node: unknown = document.convert(latex, { display: true });
    if (!(node instanceof LiteElement)) return { _tag: "Left", left: "MathJax returned no SVG" };
    const message = errorOf(node);
    return message == null ? { _tag: "Right", right: node } : { _tag: "Left", left: message };
  }

  return {
    texGlyphs(host, name, parts, separators, fontSize) {
      // The text parts depend on the fonts of the project that runs.
      const key = JSON.stringify([name, parts, separators, fontSize, String(host.fontsId())]);
      const known = cache.get(key);
      if (known != null) return known;
      const after = (i: number): string => separators[i] ?? "";
      const root = parse(host, latexOf(host, name, parts, separators), name);
      if (root._tag === "Left") {
        // Name the part that does not parse alone, if one does not.
        for (const [i, p] of parts.entries()) {
          const alone = parse(host, latexOf(host, name, [p], []), name);
          if (alone._tag === "Right") continue;
          const which = parts.length > 1 ? `part ${String(i)}, ` : "";
          fail(host, name, `${which}"${p}", does not parse: ${alone.left}`);
        }
        fail(host, name, `"${parts.map((p, i) => p + after(i)).join("")}" does not parse: ${root.left}`);
      }
      const s = fontSize * UNITS_PER_EM_PER_SIZE * 0.001;
      // MathJax's SVG is y down (its root group flips the font's y up): flip it back.
      const glyphs = collect(host, shapes, name, root.right, parts.length, [s, 0, 0, -s, 0, 0]);
      cache.set(key, glyphs);
      return glyphs;
    },
  };
}
