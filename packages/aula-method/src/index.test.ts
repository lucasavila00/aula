import { expect, test } from "vitest";
import {
  defineChapter,
  defineProject,
  m,
  readChapter,
  renderChapter,
  say,
  show,
  type OpenMove,
  type Row,
} from "@beff/aula";
import { estimateNarration, narrationScript } from "@beff/aula/text";

import { findings, paragraph, type ParagraphNotes } from "./index.ts";

const theme: m.Theme = {
  background: "#000000",
  heading: "#FFFFFF",
  accent: "#FFFF00",
  docked: "#888888",
  headingSize: 52,
  kickerSize: 20,
  dockedSize: 24,
  numberSize: 16,
};

/** The diagnostics of a one-chapter project: reading it (the text rules of `check`) and running its code
 * on the estimated narration (the chapter checks of `check`), each as `<severity> line <n>: <message>`. */
function diagnostics(chapter: ReturnType<typeof defineChapter>): { check: string[]; lint: string[] } {
  const project = defineProject({ title: "A project", theme, chapters: [chapter] });
  const read = readChapter(project, 1);
  if (read.value === undefined) throw new Error("the chapter did not read");
  const narration = estimateNarration(narrationScript(project.title, [read.value])[1] ?? []);
  const render = renderChapter(project, 1, { narration, lint: true });
  const lines = (run: { diagnostics: typeof read.diagnostics }): string[] =>
    run.diagnostics.map((d) => `${d.severity} line ${String(d.location?.line)}: ${d.message}`);
  return { check: lines(read), lint: lines(render) };
}

/** A one-paragraph chapter: `first` starts it, then one say and the open move `note` with a
 * function. */
const chapter = (first: Row, line: Row, note: OpenMove) =>
  defineChapter({
    heading: "Two squares",
    metaphor: "a square tiled with unit squares",
    rows: () => [
      first,
      line,
      note((s) => {
        s.play(m.FadeIn(m.Square({ sideLength: 2 })), { runTime: 0.5 });
      }),
    ],
  });

test("each broken rule is a warning", () => {
  const broken = chapter(
    paragraph``({ sources: [] }),
    say`A square with sides of one unit has an area of one.`,
    show`a caption under a dashed square`,
  );
  expect(diagnostics(broken)).toMatchInlineSnapshot(`
    {
      "check": [
        "warning line 58: the paragraph has no mechanism: name the one mechanism that the viewer must understand",
        "warning line 58: the paragraph has no sources (give its sources, or ["recap"])",
        "warning line 60: slide pattern ("caption"): show it, don't write it",
        "warning line 58: the video must end with a recap paragraph (sources: ["recap"])",
      ],
      "lint": [
        "warning line 58: the paragraph has no mechanism: name the one mechanism that the viewer must understand",
        "warning line 58: the paragraph has no sources (give its sources, or ["recap"])",
        "warning line 60: slide pattern ("caption"): show it, don't write it",
        "warning line 58: the video must end with a recap paragraph (sources: ["recap"])",
      ],
    }
  `);
});

test("a recap with sources and a mechanism passes", () => {
  const clean = chapter(
    paragraph`the area grows four times.`({ sources: ["recap"] }),
    say`So the square with sides of two holds four unit squares.`,
    show`the four unit squares hold`,
  );
  expect(diagnostics(clean)).toMatchInlineSnapshot(`
    {
      "check": [],
      "lint": [],
    }
  `);
});

test("a kit adds its own findings", () => {
  const notes: ParagraphNotes = { sources: ["recap"], mechanism: "the area grows." };
  const wrapped = paragraph`the area grows.`(notes, (p, c) => [
    ...findings(p, c, notes),
    ...p.moves
      .filter((move) => !move.note.includes("unit"))
      .map((move) => ({ message: "name the unit", at: move.place })),
  ]);
  expect(diagnostics(chapter(wrapped, say`The square grows.`, show`the square grows`)).check).toMatchInlineSnapshot(`
    [
      "warning line 102: name the unit",
    ]
  `);
});

/** A one-paragraph recap chapter whose one move runs `move`. */
const onScreen = (move: (s: m.Scene) => void) =>
  defineChapter({
    heading: "Two squares",
    metaphor: "a square tiled with unit squares",
    rows: () => [
      paragraph`the area grows four times.`({ sources: ["recap"] }),
      say`So the square with sides of two holds four unit squares.`,
      show`the square appears with its names`(move),
    ],
  });

test("a text on screen has at most three words and does not repeat the narration", () => {
  const texts = onScreen((s) => {
    s.play(
      m.FadeIn(m.Text("area 4", { fontSize: 24 }).moveTo([-4, 2])),
      m.FadeIn(m.Text("one big square of four", { fontSize: 24 }).moveTo([-4, 0])),
      m.FadeIn(m.Text("holds four unit", { fontSize: 24 }).moveTo([-4, -2])),
      m.FadeIn(m.Code({ codeString: "const side = two * one;" }).moveTo([3, 2])),
      m.FadeIn(m.MathTex("a = s \\cdot s \\text{ for every square}").moveTo([3, -2])),
      { runTime: 0.5 },
    );
  });
  expect(diagnostics(texts)).toMatchInlineSnapshot(`
    {
      "check": [],
      "lint": [
        "warning line 123: text on screen over 3 words: "one big square of four"; make it shorter",
        "warning line 123: text on screen repeats the narration: "holds four unit"; use other words",
      ],
    }
  `);
});

/** A chapter with a dashed square and the text `label` at `at`. */
const dashed = (label: string, at: m.Point) =>
  onScreen((s) => {
    const square = m.DashedVMobject(m.Square({ sideLength: 2 }));
    s.play(m.Create(square), m.FadeIn(m.Text(label, { fontSize: 24 }).moveTo(at)), { runTime: 0.5 });
  });

test("a dashed shape needs an attribution text near it", () => {
  expect({
    near: diagnostics(dashed("Smith's view", [0, 1.4])).lint,
    far: diagnostics(dashed("Smith's view", [5, 3])).lint,
    other: diagnostics(dashed("side 2", [0, 1.4])).lint,
  }).toMatchInlineSnapshot(`
    {
      "far": [
        "warning line 147: dashed shape with no attribution text near it: put a text that says whose view it is, such as "Smith's view", next to it",
      ],
      "near": [],
      "other": [
        "warning line 147: dashed shape with no attribution text near it: put a text that says whose view it is, such as "Smith's view", next to it",
      ],
    }
  `);
});

/** A dashed square at the right. */
const square = () => m.DashedVMobject(m.Square({ sideLength: 2 }).moveTo([3, 0]));
/** The attribution text "Smith's view" at `at`. */
const label = (at: m.Point) => m.Text("Smith's view", { fontSize: 24 }).moveTo(at);

test("a dashed shape is compared with each attribution text where it is at that instant", () => {
  expect({
    sameTextTwice: diagnostics(
      onScreen((s) => {
        s.play(m.FadeIn(label([-4, 2])), { runTime: 0.5 });
        s.play(m.Create(square()), m.FadeIn(label([3, 1.4])), { runTime: 0.5 });
      }),
    ).lint,
    textMovedNear: diagnostics(
      onScreen((s) => {
        const text = label([-4, 2]);
        s.play(m.FadeIn(text), m.Create(square()), { runTime: 0.5 });
        s.play(text.animate.moveTo([3, 1.4]), { runTime: 0.5 });
      }),
    ).lint,
    bothTextsFar: diagnostics(
      onScreen((s) => {
        s.play(m.FadeIn(label([-4, 2])), { runTime: 0.5 });
        s.play(m.Create(square()), m.FadeIn(label([-4, -2])), { runTime: 0.5 });
      }),
    ).lint,
  }).toMatchInlineSnapshot(`
    {
      "bothTextsFar": [
        "warning line 191: dashed shape with no attribution text near it: put a text that says whose view it is, such as "Smith's view", next to it",
      ],
      "sameTextTwice": [],
      "textMovedNear": [],
    }
  `);
});
