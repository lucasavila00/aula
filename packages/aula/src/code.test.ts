// m.Code on the engine component: its parts, its colours and the fallback to plain text.
import { expect, test } from "vitest";

import { readRows } from "./engine.ts";
import { defineChapter, m, paragraph, say, show } from "./index.ts";

const SOURCE = `const x = 1;\n\nfunction f() {\n  return x;\n}`;

test("the parts are the background, the line numbers and the lines of characters", () => {
  const code = m.Code({ codeString: SOURCE, language: "typescript" });
  expect(code.submobjects.length).toBe(3);
  expect(code.lineNumbers?.text()).toBe("12345");
  expect(code.codeLines.text()).toBe("constx=1;functionf(){returnx;}");
  // One part for each line, one for each character that is not whitespace, in its colour.
  expect(code.codeLines.submobjects.map((line) => line.submobjects.map((c) => c.getFillColor()).join(" ")))
    .toMatchInlineSnapshot(`
      [
        "#C678DD #C678DD #C678DD #C678DD #C678DD #E06C75 #C678DD #E5C07B #DCDFE4",
        "",
        "#C678DD #C678DD #C678DD #C678DD #C678DD #C678DD #C678DD #C678DD #61AFEF #DCDFE4 #DCDFE4 #DCDFE4",
        "#C678DD #C678DD #C678DD #C678DD #C678DD #C678DD #E06C75 #DCDFE4",
        "#DCDFE4",
      ]
    `);
  expect(code.background.getFillColor()).toMatchInlineSnapshot(`"#282C34"`);
  expect(code.getCenter().map((v) => Math.abs(v) < 1e-9)).toEqual([true, true]);
});

test("a line is a part that moves and fades alone", () => {
  const code = m.Code({ codeString: SOURCE, language: "ts", addLineNumbers: false });
  expect(code.lineNumbers).toBeUndefined();
  const line = code.codeLines.submobjects[3];
  if (line === undefined) throw new Error("no line 4");
  const before = code.codeLines.submobjects[2]?.getCenter();
  m.settle(line.animate.setOpacity(0.2).shift(m.RIGHT));
  expect(line.getFillOpacity()).toBeCloseTo(0.2, 9);
  expect(code.codeLines.submobjects[2]?.getCenter()).toEqual(before);
});

test("the light style, the window and the options of the panel and the text", () => {
  const code = m.Code({
    codeString: "fn main() {}",
    language: "rust",
    formatterStyle: "light",
    background: "window",
    backgroundConfig: { strokeColor: m.BLACK, cornerRadius: 0 },
    paragraphConfig: { fontSize: 30 },
  });
  expect(code.background.submobjects[0]?.submobjects.length).toBe(3);
  expect(code.background.getStrokeColor()).toBe(m.BLACK);
  expect(code.codeLines.fontSize).toBeCloseTo(30, 9);
  expect(code.codeLines.submobjects[0]?.submobjects[0]?.getFillColor()).toMatchInlineSnapshot(`"#A626A4"`);
});

test("an unknown language is plain text, and check reports it at the chapter line", () => {
  let listing: m.Code | undefined;
  const chapter = defineChapter({
    heading: "Code",
    metaphor: "a listing",
    rows: () => {
      listing = m.Code({ codeString: "PRINT 1", language: "klingon" });
      const shown = listing;
      return [paragraph(), say("A listing."), show("the listing", (s) => s.add(shown))];
    },
  });
  const theme = { background: "#000000", heading: m.WHITE, accent: m.YELLOW, docked: m.WHITE };
  const sizes = { headingSize: 52, kickerSize: 20, dockedSize: 24, numberSize: 16 };
  const { diagnostics } = readRows(chapter, { ...theme, ...sizes }, { number: 1, count: 1, file: "code.ts" });
  expect(diagnostics.map((d) => [d.severity, d.message, d.location?.file, d.location?.line])).toMatchInlineSnapshot(`
    [
      [
        "warning",
        "Code: aula has no grammar for the language "klingon", so the code is plain text; give a language name or file extension that bat knows, such as typescript, rust, python, json or bash",
        "code.ts",
        67,
      ],
    ]
  `);
  const line = listing?.codeLines.submobjects[0];
  const colors = new Set(line?.submobjects.map((c) => c.getFillColor()));
  expect([...colors]).toEqual(["#DCDFE4"]);
});
