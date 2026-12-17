// m.Code on the engine component: its parts, its colours, plain text and a language with no
// grammar.
import path from "node:path";

import { expect, test } from "vitest";

import { AulaChapter, AulaThumbnail, AulaVideo, m, paragraph, readChapter, say, show, videoRun } from "../src/index.ts";
import { getG2pMemoized, stackFrames } from "aula-engine";
import { resolvedVideo, lazy } from "./test-inputs.ts";
import { nodeEngine } from "../src/node.ts";

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());

const SOURCE = `const x = 1;\n\nfunction f() {\n  return x;\n}`;

test("the parts are the background, the line numbers and the lines of characters", async () => {
  await using run = await videoRun(await nodeEngine());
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
});

test("the block sits where Manim's does: left of the origin by its line numbers", async () => {
  await using run = await videoRun(await nodeEngine());
  // Manim CE 0.22.1: centre [-0.6219, 0], width 2.4997, height 0.9385 (a different font).
  const code = m.Code({ codeString: "print(1)", language: "python" });
  const [x, y] = code.getCenter();
  expect(Math.abs(x - -0.6219)).toBeLessThan(1e-3);
  expect(Math.abs(y)).toBeLessThan(1e-3);
  expect(code.width).toBeCloseTo(2.4997, 1);
  expect(code.height).toBeCloseTo(0.9385, 2);
});

test("a line is a part that moves and fades alone", async () => {
  await using run = await videoRun(await nodeEngine());
  const code = m.Code({ codeString: SOURCE, language: "ts", addLineNumbers: false });
  expect(code.lineNumbers).toBeUndefined();
  const line = code.codeLines.submobjects[3];
  if (line == null) throw new Error("no line 4");
  const before = code.codeLines.submobjects[2]?.getCenter();
  const dim = line.animate.setOpacity(0.2).shift(m.RIGHT);
  dim.begin();
  dim.finish();
  expect(line.getFillOpacity()).toBeCloseTo(0.2, 9);
  expect(code.codeLines.submobjects[2]?.getCenter()).toEqual(before);
});

test("the light style, the window and the options of the panel and the text", async () => {
  await using run = await videoRun(await nodeEngine());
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

test("a language with no grammar is an error at the Code call", async () => {
  await using run = await videoRun(await nodeEngine());
  let call: Error | undefined | null;
  const chapter = AulaChapter({
    id: "code",
    heading: say`Code`,
    metaphor: "a listing",
    camera: "off",
    timeline: () => {
      call = new Error("the line before the Code call");
      const listing = m.Code({ codeString: "PRINT 1", language: "klingon" });
      return [paragraph({}, {}), say`A listing.`, show`the listing``25%`((s) => s.add(listing))];
    },
  });
  const theme = { background: "#000000", heading: m.WHITE, accent: m.YELLOW, docked: m.WHITE };
  const sizes = { headingSize: 52, kickerSize: 20, dockedSize: 24, numberSize: 16 };
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "code",
      music: false,
      title: say`Code`,
      theme: { picture: { ...theme, ...sizes } },
      chapters: [lazy(chapter)],
    }),
  );
  const host = {
    frames: (made: Error) => stackFrames(engine, made),
    name: (file: string) => path.basename(file),
    exists: () => true,
  };
  const { ok, diagnostics } = readChapter(project, 1, { host });
  expect(ok).toBe(false);
  expect(diagnostics.map((d) => [d.severity, d.message, d.location?.file])).toMatchInlineSnapshot(`
    [
      [
        "error",
        "video code, chapter 1: Code: aula has no grammar for the language "klingon"",
        "code.test.ts",
      ],
    ]
  `);
  const before = call == null ? undefined : stackFrames(engine, call)[0]?.line;
  expect(diagnostics[0]?.location?.line).toBe((before ?? 0) + 1);
  expect(diagnostics[0]?.hint).toContain("TypeScript");
});

test("with no language, the code is plain text", async () => {
  await using run = await videoRun(await nodeEngine());
  const line = m.Code({ codeString: "PRINT 1" }).codeLines.submobjects[0];
  const colors = new Set(line?.submobjects.map((c) => c.getFillColor()));
  expect([...colors]).toEqual(["#DCDFE4"]);
});
