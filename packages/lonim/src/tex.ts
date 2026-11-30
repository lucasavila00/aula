// LaTeX to glyph paths for m.MathTex and m.Tex: MathJax (TeX input, SVG output, the lite DOM)
// runs in Node and in the browser with no TeX installation. Each part is wrapped in
// `\class{lonim-<i>}{…}`, so each glyph path of the SVG knows its part. The engine (`engine.tex`)
// reads the path data; this file only walks the SVG tree and composes the transforms.
import { LiteElement } from "mathjax-full/js/adaptors/lite/Element.js";
import type { LiteNode } from "mathjax-full/js/adaptors/lite/Element.js";
import { liteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "mathjax-full/js/handlers/html.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import { mathjax } from "mathjax-full/js/mathjax.js";
import { SVG } from "mathjax-full/js/output/svg.js";

import { EngineError } from "./errors.ts";
import type { Glyph } from "./generated/interfaces/lonim-engine-engine.js";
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

/** The TeX packages that MathTex and Tex know (docs/api.md lists them). */
export const PACKAGES: readonly string[] = [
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
export type Affine = [number, number, number, number, number, number];

export type { Glyph };

/** LaTeX that MathJax cannot parse: `texGlyphs` names the part. */
class LatexError extends Error {
  override readonly name = "LatexError";
}

/** The function that draws formulas: its name starts each error. */
export type Formula = "MathTex" | "Tex";

/** Throws the error of a formula that lonim cannot draw, with the fix. */
function fail(name: Formula, message: string): never {
  throw new EngineError({
    severity: "error",
    message: `${name}: ${message}`,
    hint: "each argument and each {{ }} group must be LaTeX that parses alone (MathJax with the TeX packages of docs/api.md); colour parts with setColorByTex",
    stack: [],
    related: [],
  });
}

/** Manim: at font size 48 one em (10 TeX points) is half a unit. MathJax uses 1000 units per em. */
const UNITS_PER_EM_PER_SIZE = 1 / 96;

let converter: ((latex: string) => LiteElement) | undefined;

function convert(latex: string): LiteElement {
  if (converter === undefined) {
    const adaptor = liteAdaptor();
    RegisterHTMLHandler(adaptor);
    const tex = new TeX({
      packages: [...PACKAGES],
      formatError: (_jax: unknown, error: Error) => {
        throw new LatexError(error.message);
      },
    });
    const document = mathjax.document("", { InputJax: tex, OutputJax: new SVG({ fontCache: "none" }) });
    converter = (s) => {
      const node: unknown = document.convert(s, { display: true });
      if (!(node instanceof LiteElement)) throw new LatexError("MathJax returned no SVG");
      return node;
    };
  }
  return converter(latex);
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
function transformOf(formula: Formula, text: string): Affine {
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
    } else fail(formula, `MathJax wrote a transform that lonim cannot read: ${text}`);
    m = compose(m, step);
  }
  return m;
}

function attribute(e: LiteElement, name: string): string | undefined {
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
function collect(name: Formula, root: LiteElement, count: number, m: Affine): Glyph[][] {
  const parts: Glyph[][] = Array.from({ length: count }, () => []);
  let last = 0;
  const glyph = (part: number | undefined, d: string, at: Affine): void => {
    const i = part ?? last;
    last = i;
    parts[i]?.push({ d, transform: at });
  };
  const walk = (node: LiteNode, outer: Affine, part: number | undefined, nested: boolean): void => {
    if (!(node instanceof LiteElement)) return;
    const own = /\blonim-(\d+)\b/.exec(attribute(node, "class") ?? "");
    const p = own === null ? part : Number(own[1]);
    const t = attribute(node, "transform");
    let at = t === undefined ? outer : compose(outer, transformOf(name, t));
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
        fail(name, `the MathJax TeX font has no glyph for ${JSON.stringify(text)}`);
      }
      case "title":
      case "desc":
      case "defs":
        return;
      default:
        fail(name, `MathJax drew a <${node.kind}>, which lonim cannot draw`);
    }
    for (const child of node.children) walk(child, at, p, nested || node.kind === "svg");
  };
  walk(root, m, undefined, false);
  return parts;
}

/** Text-mode LaTeX (`Tex`) as math: the text between `$` signs stays math, the rest goes in
 * `\text{…}`. */
function textMode(s: string): string {
  const pieces = s.split(/(?<!\\)\$/);
  if (pieces.length % 2 === 0) fail("Tex", `"${s}" has an odd number of $ signs`);
  return pieces.map((piece, i) => (i % 2 === 1 ? `{${piece}}` : piece === "" ? "" : `\\text{${piece}}`)).join("");
}

function body(part: string, name: Formula): string {
  return name === "Tex" ? textMode(part) : part;
}

const cache = new Map<string, Glyph[][]>();

/** The root of the SVG of `latex`, or the message of MathJax when it does not parse. */
function parse(latex: string): LiteElement | string {
  try {
    return convert(latex);
    // oxlint-disable-next-line lonim/no-catch -- MathJax reports bad LaTeX by throwing; texGlyphs then finds the part that does not parse
  } catch (e) {
    if (e instanceof LatexError) return e.message;
    throw e;
  }
}

/** The glyphs of each part of a formula of `name`, at `fontSize`, centred later by the engine.
 * Tex reads the parts as text-mode LaTeX, MathTex as math. A formula that does not parse throws
 * an EngineError that names the part. */
export function texGlyphs(name: Formula, parts: readonly string[], separator: string, fontSize: number): Glyph[][] {
  const key = JSON.stringify([name, parts, separator, fontSize]);
  const known = cache.get(key);
  if (known !== undefined) return known;
  const root = parse(parts.map((p, i) => `\\class{lonim-${String(i)}}{${body(p, name)}}`).join(separator));
  if (typeof root === "string") {
    // Name the part that does not parse alone, if one does not.
    for (const [i, p] of parts.entries()) {
      const alone = parse(body(p, name));
      if (typeof alone !== "string") continue;
      const which = parts.length > 1 ? `part ${String(i)}, ` : "";
      fail(name, `${which}"${p}", does not parse: ${alone}`);
    }
    fail(name, `"${parts.join(separator)}" does not parse: ${root}`);
  }
  const s = fontSize * UNITS_PER_EM_PER_SIZE * 0.001;
  // MathJax's SVG is y down (its root group flips the font's y up): flip it back.
  const glyphs = collect(name, root, parts.length, [s, 0, 0, -s, 0, 0]);
  cache.set(key, glyphs);
  return glyphs;
}
