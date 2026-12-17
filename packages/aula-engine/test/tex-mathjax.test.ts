import { expect, test } from "vitest";

import { type TexHost, texClient } from "../src/tex-mathjax.ts";

/** A host that shapes each character of a text part as one small path, and counts its calls. */
function countingHost(): TexHost & { calls: () => number } {
  let calls = 0;
  return {
    fontsId: () => "fake",
    shapeText: (text) => {
      calls += 1;
      return {
        glyphs: text.split("").map((c, i) => `M${String(i)} 0L${String(c.charCodeAt(0) % 7)} 1Z`),
        width: text.length * 0.5,
        height: 0.7,
        depth: 0.2,
        missing: [],
      };
    },
    fault: (message, hint) => {
      throw new Error(`${message} (${hint})`);
    },
    calls: () => calls,
  };
}

const FORMULA = ["\\text{area } \\textbf{A} = \\pi r^2", "\\boxed{\\cancel{z}}"];

test("a client keeps its shapes and formulas, and a second client shares none of them", () => {
  const host = countingHost();
  const first = texClient();
  const glyphs = first.texGlyphs(host, "MathTex", FORMULA, [" ", ""], 36);
  const shaped = host.calls();
  expect(shaped).toBeGreaterThan(0);
  expect(first.texGlyphs(host, "MathTex", FORMULA, [" ", ""], 36)).toBe(glyphs);
  expect(host.calls()).toBe(shaped);
  const second = texClient().texGlyphs(host, "MathTex", FORMULA, [" ", ""], 36);
  expect(second).not.toBe(glyphs);
  expect(second).toEqual(glyphs);
  expect(host.calls()).toBe(2 * shaped);
});

test("the glyphs of a formula with text parts, with a fake host", () => {
  expect(texClient().texGlyphs(countingHost(), "MathTex", FORMULA, [" ", ""], 36)).toMatchSnapshot();
});

test("a formula that does not parse throws the fault of its host, which names the part", () => {
  expect(() => texClient().texGlyphs(countingHost(), "Tex", ["ok", "odd $"], ["", ""], 48)).toThrow(
    'Tex: "odd $" has an odd number of $ signs',
  );
});
