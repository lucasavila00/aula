// m.MathTex, m.Tex and m.TransformMatchingTex on the engine component.
import { expect, test } from "vitest";

import { m } from "../src/index.ts";
import { videoRun } from "../src/commands.ts";
import { pageEngine } from "aula-engine/test";

test("each argument is a part of glyph paths, centred on the origin", async () => {
  await using _run = await videoRun(await pageEngine());
  const f = m.MathTex("a^2", "+", "b^2", "=", "c^2");
  expect(f.texStrings).toEqual(["a^2", "+", "b^2", "=", "c^2"]);
  expect(f.texString).toBe("a^2 + b^2 = c^2");
  expect(f.submobjects.map((p) => p.submobjects.length)).toEqual([2, 1, 2, 1, 2]);
  expect(f.getCenter()[0]).toBeCloseTo(0, 9);
  expect(f.getCenter()[1]).toBeCloseTo(0, 9);
  expect(f.submobjects[0]?.getFillColor()).toBe(m.WHITE);
  expect(f.submobjects[0]?.submobjects[0]?.getStrokeWidth()).toBe(0);
});

test("the size follows fontSize as in Manim: one em is fontSize / 96 units", async () => {
  await using _run = await videoRun(await pageEngine());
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

test("{{ }} groups become parts; an isolated substring is a group of the glyphs of its part, as in Manim CE", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(m.MathTex("{{a}}^2 + {{b}}^2").texStrings).toEqual(["a", "^2 +", "b", "^2"]);
  expect(m.Tex("Area ", "$\\pi r^2$").texString).toBe("Area $\\pi r^2$");
  const f = m.MathTex("x + y = z", { substringsToIsolate: ["x", "z"] });
  expect(f.texStrings).toEqual(["x + y = z"]);
  expect(f.submobjects.length).toBe(1);
  const part = f.submobjects[0];
  // The part's submobjects are its glyphs, flat: x, +, y, = and z.
  const glyphs = part?.submobjects ?? [];
  expect(glyphs.map((c) => c.submobjects.length)).toEqual([0, 0, 0, 0, 0]);
  expect(f.getPartByTex("x + y = z")).toBe(part);
  // The group of x holds the same glyph that the part holds; it is not in the tree.
  const x = f.getPartByTex("x");
  expect(x?.submobjects).toEqual([glyphs[0]]);
  expect(x?.submobjects[0]).toBe(glyphs[0]);
  expect(f.getPartByTex("x")).toBe(x);
  expect(f.getFamily().includes(x ?? f)).toBe(false);
  expect(f.getPartByTex("z")?.submobjects[0]).toBe(glyphs[4]);
  expect(f.getPartByTex("y")).toBeUndefined();
  // Colouring through the group colours the glyph that is drawn.
  f.setColorByTex("x", m.YELLOW);
  expect(glyphs.map((g) => g.getFillColor())).toEqual([m.YELLOW, m.WHITE, m.WHITE, m.WHITE, m.WHITE]);
  // Several tex strings are still several parts; a copy finds the glyphs of the copy.
  const source = m.MathTex("a", "b + c", { texToColorMap: { c: m.YELLOW } });
  const g = source.copy();
  expect(g.submobjects.length).toBe(2);
  expect(g.getPartByTex("c")?.submobjects[0]).toBe(g.submobjects[1]?.submobjects[2]);
  expect(g.submobjects[1]?.submobjects[2]?.getFillColor()).toBe(m.YELLOW);
  g.setColorByTex("c", m.RED);
  expect(g.submobjects[1]?.submobjects[2]?.getFillColor()).toBe(m.RED);
  expect(source.submobjects[1]?.submobjects[2]?.getFillColor()).toBe(m.YELLOW);
  expect(g.getPartByTex("b + c")?.submobjects[0]?.getFillColor()).toBe(m.WHITE);
});

test("parts are found, indexed and coloured by their LaTeX", async () => {
  await using _run = await videoRun(await pageEngine());
  const f = m.MathTex("E", "=", "m", "c^2");
  // As in Manim CE: a part matches when its LaTeX is the text, case and all.
  expect(f.getPartByTex("c^2")).toBe(f.submobjects[3]);
  expect(f.indexOfPart(f.getPartByTex("c^2") ?? f)).toBe(3);
  expect(f.getPartByTex("c")).toBeUndefined();
  expect(f.getPartByTex("C^2")).toBeUndefined();
  expect(f.getPartByTex("q")).toBeUndefined();
  f.setColorByTex("c", m.YELLOW);
  expect(f.submobjects.map((p) => p.getFillColor())).toEqual([m.WHITE, m.WHITE, m.WHITE, m.WHITE]);
  f.setColorByTex("m", m.YELLOW);
  expect(f.submobjects.map((p) => p.getFillColor())).toEqual([m.WHITE, m.WHITE, m.YELLOW, m.WHITE]);
  const mapped = m.MathTex("a", "+", "b", { texToColorMap: { b: m.YELLOW } });
  expect(mapped.submobjects[2]?.getFillColor()).toBe(m.YELLOW);
  expect(() => f.indexOfPart(m.Dot())).toThrowErrorMatchingInlineSnapshot(
    `[AulaError: indexOfPart: the Mobject is not a part of this formula]`,
  );
});

test("every part with the LaTeX changes, and the first one is found, as in Manim CE", async () => {
  await using _run = await videoRun(await pageEngine());
  const f = m.MathTex("x", "+", "x", "=", "2x");
  expect(f.getPartByTex("x")).toBe(f.submobjects[0]);
  f.setColorByTex("x", m.YELLOW);
  expect(f.submobjects.map((p) => p.getFillColor())).toEqual([m.YELLOW, m.WHITE, m.YELLOW, m.WHITE, m.WHITE]);
  f.setOpacityByTex("x", 0.25, 0.75);
  expect(f.submobjects.map((p) => p.submobjects[0]?.getFillOpacity())).toEqual([0.25, 0.75, 0.25, 0.75, 0.75]);
  const isolated = m.MathTex("x + y = z", { substringsToIsolate: ["x"] });
  expect(isolated.getPartByTex("x")?.submobjects[0]).toBe(isolated.submobjects[0]?.submobjects[0]);
});

test("Tex reads text mode, with math between $ signs", async () => {
  await using _run = await videoRun(await pageEngine());
  const t = m.Tex("Area is $\\pi r^2$");
  // "Areais" (6 letters), then π, r and 2.
  expect(t.submobjects[0]?.submobjects.length).toBe(9);
  // A backslash belongs to the one character after it: `\\$` starts math, and `\$` is a dollar sign.
  const glyphs = (text: string) => m.Tex(text).submobjects[0]?.submobjects.length;
  expect(glyphs("first line\\\\$x$")).toBe(glyphs("first line\\\\ $x$"));
  expect(glyphs("\\$5")).toBe(2);
  // Each `$` of `$a$$b$` is that of a formula in the line.
  expect(glyphs("$a$$b$")).toBe(2);
  expect(() => m.Tex("a \\\\\\$b$")).toThrow("has an odd number of $ signs");
});

test("in Tex, a \\\\ and a $$…$$ start a line, and the lines are centred, as in Manim", async () => {
  await using _run = await videoRun(await pageEngine());
  /** The centre of each part. */
  const centres = (...parts: string[]) => m.Tex(...parts).submobjects.map((part) => part.getCenter());
  for (const [parts, lines] of [
    [["wide line \\\\", "a"], 2],
    [["wide line ", "$$x$$"], 2],
    [["wide line ", "$$\\frac{x}{y}$$", " a"], 3],
  ] as const) {
    const all = centres(...parts);
    expect(all.length).toBe(lines);
    for (const [x] of all) expect(Math.abs(x)).toBeLessThan(0.1);
    for (const [i, [, y]] of all.slice(1).entries()) expect(y).toBeLessThan((all[i]?.[1] ?? 0) - 0.3);
  }
  const height = (text: string) => m.Tex(text).height;
  expect(height("a\\\\[20pt] b")).toBeGreaterThan(height("a\\\\ b") + 0.5);
  // One formula alone has no other line.
  expect(height("$$x$$")).toBeCloseTo(height("$x$"), 9);
  expect(() => m.Tex("\\textbf{a\\\\b}")).toThrow("starts a line between { and }");
  expect(() => m.Tex("$$a$")).toThrow("has a $$ with no $$ after its math");
});

test("LaTeX that does not parse, or that the font cannot draw, is a AulaError", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(() => m.MathTex("\\frac{a}{b}", "\\foo")).toThrowErrorMatchingInlineSnapshot(
    `[AulaError: MathTex: part 1, "\\foo", does not parse: Undefined control sequence \\foo]`,
  );
  expect(() => m.MathTex("x^")).toThrowErrorMatchingInlineSnapshot(
    `[AulaError: MathTex: "x^", does not parse: Missing superscript or subscript argument]`,
  );
  expect(() => m.MathTex("é")).toThrowErrorMatchingInlineSnapshot(
    `[AulaError: MathTex: the MathJax TeX font has no glyph for "é"]`,
  );
  expect(() => m.Tex("a $b")).toThrowErrorMatchingInlineSnapshot(
    `[AulaError: Tex: "a $b" has an odd number of $ signs]`,
  );
});

test("TransformMatchingTex morphs the parts with the same LaTeX, then puts the source parts back, as Manim CE", async () => {
  await using _run = await videoRun(await pageEngine());
  const a = m.MathTex("x", "+", "y");
  const b = m.MathTex("y", "=", "x").shift(m.UP);
  const left = b.submobjects[2]?.getCenter() ?? m.ORIGIN;
  const before = a.submobjects[0]?.getCenter() ?? m.ORIGIN;
  const match = m.TransformMatchingTex(a, b);
  match.begin();
  match.interpolate(1);
  const moved = a.submobjects[0]?.getCenter() ?? m.ORIGIN;
  expect(moved[0]).toBeCloseTo(left[0], 9);
  expect(moved[1]).toBeCloseTo(left[1], 9);
  expect(a.submobjects[1]?.getFillOpacity()).toBe(0);
  // Manim's clean_up_from_scene: every animation back to 0.
  match.finish();
  const back = a.submobjects[0]?.getCenter() ?? m.ORIGIN;
  expect(back[0]).toBeCloseTo(before[0], 9);
  expect(back[1]).toBeCloseTo(before[1], 9);
  expect(a.submobjects[1]?.getFillOpacity()).toBe(1);
});

test("TransformMatchingTex fades the parts that keyMap pairs piece by piece, as Manim CE's FadeTransformPieces", async () => {
  await using _run = await videoRun(await pageEngine());
  const a = m.MathTex("x", "+", "y");
  const b = m.MathTex("x", "-", "y").shift(m.UP);
  const minus = b.submobjects[1];
  const match = m.TransformMatchingTex(a, b, { keyMap: { "+": "-" } });
  match.begin();
  match.interpolate(1);
  // "+" takes the box of "-" while it fades out; it does not morph into it.
  const plus = a.submobjects[1];
  expect(plus?.getCenter()[0]).toBeCloseTo(minus?.getCenter()[0] ?? 0, 9);
  expect(plus?.getCenter()[1]).toBeCloseTo(minus?.getCenter()[1] ?? 0, 9);
  expect(plus?.width).toBeCloseTo(minus?.width ?? 0, 9);
  expect(plus?.getFillOpacity()).toBe(0);
  match.finish();
});

test("TransformMatchingTex morphs all the parts with one LaTeX as one group, and moves the other parts toward the parts with no match, as Manim CE", async () => {
  await using _run = await videoRun(await pageEngine());
  // Two "x" parts become three: Manim's align_submobjects sends the first part and its copy
  // to the first two "x" of the target, and the second part to the third.
  const a = m.MathTex("x", "+", "x");
  const b = m.MathTex("x", "x", "=", "x").shift(m.UP);
  const third = b.submobjects[3]?.getCenter() ?? m.ORIGIN;
  const equals = b.submobjects[2]?.getCenter() ?? m.ORIGIN;
  const match = m.TransformMatchingTex(a, b);
  match.begin();
  match.interpolate(1);
  const second = a.submobjects[2]?.getCenter() ?? m.ORIGIN;
  expect(second[0]).toBeCloseTo(third[0], 9);
  expect(second[1]).toBeCloseTo(third[1], 9);
  // "+" has no match: it moves to "=", the target part with no match, while it fades out.
  const plus = a.submobjects[1]?.getCenter() ?? m.ORIGIN;
  expect(plus[0]).toBeCloseTo(equals[0], 9);
  expect(plus[1]).toBeCloseTo(equals[1], 9);
  expect(a.submobjects[1]?.getFillOpacity()).toBe(0);
  match.finish();
});
