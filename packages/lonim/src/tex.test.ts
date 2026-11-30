// m.MathTex, m.Tex and m.TransformMatchingTex on the engine component.
import { expect, test } from "vitest";

import { m } from "./index.ts";
import { EngineError } from "./errors.ts";

function latexError(f: () => unknown): string {
  try {
    f();
  } catch (e) {
    if (e instanceof EngineError) return `${e.code}: ${e.message}`;
    throw e;
  }
  return "no error";
}

test("each argument is a part of glyph paths, centred on the origin", () => {
  const f = m.MathTex("a^2", "+", "b^2", "=", "c^2");
  expect(f.className()).toBe("MathTex");
  expect(f.texStrings).toEqual(["a^2", "+", "b^2", "=", "c^2"]);
  expect(f.texString).toBe("a^2 + b^2 = c^2");
  expect(f.submobjects.map((p) => p.submobjects.length)).toEqual([2, 1, 2, 1, 2]);
  expect(f.submobjects[0]?.submobjects[0]?.className()).toBe("VMobjectFromSVGPath");
  expect(f.getCenter()[0]).toBeCloseTo(0, 9);
  expect(f.getCenter()[1]).toBeCloseTo(0, 9);
  expect(f.submobjects[0]?.getFillColor()).toBe(m.WHITE);
  expect(f.submobjects[0]?.submobjects[0]?.getStrokeWidth()).toBe(0);
});

test("the size follows fontSize as in Manim: one em is fontSize / 96 units", () => {
  const x = m.MathTex("x");
  expect([x.width, x.height].map((v) => Number(v.toFixed(4)))).toMatchInlineSnapshot(`
    [
      0.2435,
      0.2265,
    ]
  `);
  const big = m.MathTex("x", { fontSize: 96 });
  expect(big.height / x.height).toBeCloseTo(2, 9);
});

test("{{ }} groups and isolated substrings become parts", () => {
  expect(m.MathTex("{{a}}^2 + {{b}}^2").texStrings).toEqual(["a", "^2 +", "b", "^2"]);
  expect(m.MathTex("x + y = z", { substringsToIsolate: ["x", "z"] }).texStrings).toEqual(["x", " + y = ", "z"]);
  expect(m.Tex("Area ", "$\\pi r^2$").texString).toBe("Area $\\pi r^2$");
});

test("parts are found, indexed and coloured by their LaTeX", () => {
  const f = m.MathTex("E", "=", "m", "c^2");
  expect(f.getPartsByTex("c").submobjects.length).toBe(1);
  expect(f.indexOfPartByTex("c^2")).toBe(3);
  expect(f.getPartByTex("q")).toBeUndefined();
  expect(f.getPartsByTex("C", { caseSensitive: false }).submobjects.length).toBe(1);
  expect(f.getPartsByTex("c", { substring: false }).submobjects.length).toBe(0);
  f.setColorByTex("m", m.YELLOW);
  expect(f.submobjects.map((p) => p.getFillColor())).toEqual([m.WHITE, m.WHITE, m.YELLOW, m.WHITE]);
  const mapped = m.MathTex("a", "+", "b", { texToColorMap: { b: m.YELLOW } });
  expect(mapped.submobjects[2]?.getFillColor()).toBe(m.YELLOW);
  expect(latexError(() => f.indexOfPart(m.Dot()))).toBe(
    "E-JS-ARGUMENT: MathTex.indexOfPart: the Mobject is not a part of this formula",
  );
});

test("Tex reads text mode, with math between $ signs", () => {
  const t = m.Tex("Area is $\\pi r^2$");
  expect(t.className()).toBe("Tex");
  // "Areais" (6 letters), then π, r and 2.
  expect(t.submobjects[0]?.submobjects.length).toBe(9);
});

test("LaTeX that does not parse, or that the font cannot draw, is E-JS-LATEX", () => {
  expect(latexError(() => m.MathTex("\\frac{a}{b}", "\\foo"))).toMatchInlineSnapshot(
    `"E-JS-LATEX: MathTex: part 1, "\\foo", does not parse: Undefined control sequence \\foo"`,
  );
  expect(latexError(() => m.MathTex("x^"))).toMatchInlineSnapshot(
    `"E-JS-LATEX: MathTex: "x^", does not parse: Missing superscript or subscript argument"`,
  );
  expect(latexError(() => m.MathTex("é"))).toMatchInlineSnapshot(
    `"E-JS-LATEX: MathTex: the MathJax TeX font has no glyph for "é""`,
  );
  expect(latexError(() => m.Tex("a $b"))).toMatchInlineSnapshot(
    `"E-JS-LATEX: Tex: "a $b" has an odd number of $ signs"`,
  );
});

test("TransformMatchingTex morphs the parts with the same LaTeX; the target takes the place", () => {
  const a = m.MathTex("x", "+", "y");
  const b = m.MathTex("y", "=", "x").shift(m.UP);
  const left = b.submobjects[2]?.getCenter() ?? m.ORIGIN;
  m.settle(m.TransformMatchingTex(a, b));
  const moved = a.submobjects[0]?.getCenter() ?? m.ORIGIN;
  expect(moved[0]).toBeCloseTo(left[0], 9);
  expect(moved[1]).toBeCloseTo(left[1], 9);
  expect(a.submobjects[1]?.getFillOpacity()).toBe(0);
  expect(latexError(() => Reflect.apply(m.TransformMatchingTex, undefined, [a, m.VGroup()]))).toBe(
    "E-JS-ARGUMENT: TransformMatchingTex: target must be a MathTex or a Tex; got a Mobject",
  );
});
