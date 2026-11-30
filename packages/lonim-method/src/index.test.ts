import { expect, test } from "vitest";
import { defineChapter, defineProject, m, readChapter, renderChapter, say, show, type Row } from "@beff/lonim";
import { estimateNarration } from "@beff/lonim/text";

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
  const project = defineProject({ title: "A project", article: "", chapters: [chapter] });
  const read = readChapter(project, 1, { theme });
  if (read.value === undefined) throw new Error("the chapter did not read");
  const metaJson = estimateNarration(project.title, [read.value]);
  const render = renderChapter(project, 1, { theme, metaJson, lint: true });
  const lines = (run: { diagnostics: typeof read.diagnostics }): string[] =>
    run.diagnostics.map((d) => `${d.severity} line ${String(d.location?.line)}: ${d.message}`);
  return { check: lines(read), lint: lines(render) };
}

/** A one-paragraph chapter: `first` starts it, then one say and one move with `note`. */
const chapter = (first: Row, text: string, note: string) =>
  defineChapter({
    heading: "Two squares",
    metaphor: "a square tiled with unit squares",
    rows: () => [
      first,
      say(text),
      show(note, (s) => {
        s.play(m.FadeIn(m.Square({ sideLength: 2 })), { runTime: 0.5 });
      }),
    ],
  });

test("each broken rule is a warning", () => {
  const broken = chapter(
    paragraph({ sources: [], mechanism: "", labels: ["area of one", "one two three four"] }),
    "A square with sides of one unit has an area of one.",
    "a caption under a dashed square",
  );
  expect(diagnostics(broken)).toMatchInlineSnapshot(`
    {
      "check": [
        "warning line 54: the paragraph has no mechanism: name the one mechanism that the viewer must understand",
        "warning line 54: the paragraph has no sources (give its sources, or ["recap"])",
        "warning line 54: label repeats the narration: "area of one"; use other words",
        "warning line 54: label over 3 words: "one two three four"; make it shorter",
        "warning line 48: slide pattern ("caption"): show it, don't write it",
        "warning line 54: dashed shape without an attribution label: add a label that says whose view it is, such as "Smith's view"",
        "warning line 54: the video must end with a recap paragraph (sources: ["recap"])",
      ],
      "lint": [
        "warning line 54: the paragraph has no mechanism: name the one mechanism that the viewer must understand",
        "warning line 54: the paragraph has no sources (give its sources, or ["recap"])",
        "warning line 54: label repeats the narration: "area of one"; use other words",
        "warning line 54: label over 3 words: "one two three four"; make it shorter",
        "warning line 48: slide pattern ("caption"): show it, don't write it",
        "warning line 54: dashed shape without an attribution label: add a label that says whose view it is, such as "Smith's view"",
        "warning line 54: the video must end with a recap paragraph (sources: ["recap"])",
      ],
    }
  `);
});

test("a recap with sources, a mechanism and short labels passes", () => {
  const clean = chapter(
    paragraph({ sources: ["recap"], mechanism: "the area grows four times.", labels: ["area 4"] }),
    "So the square with sides of two holds four unit squares.",
    "the four unit squares hold",
  );
  expect(diagnostics(clean)).toMatchInlineSnapshot(`
    {
      "check": [],
      "lint": [],
    }
  `);
});

test("a dashed shape with an attribution label passes", () => {
  const notes: ParagraphNotes = { sources: ["recap"], mechanism: "a forecast.", labels: ["Smith's view"] };
  const dashed = chapter(paragraph(notes), "Smith expects the square to grow.", "a dashed square grows");
  expect(diagnostics(dashed)).toEqual({ check: [], lint: [] });
});

test("a kit adds its own findings", () => {
  const notes: ParagraphNotes = { sources: ["recap"], mechanism: "the area grows.", labels: [] };
  const wrapped = paragraph(notes, (p, c) => [
    ...findings(p, c, notes),
    ...p.moves
      .filter((move) => !move.note.includes("unit"))
      .map((move) => ({ message: "name the unit", at: move.place })),
  ]);
  expect(diagnostics(chapter(wrapped, "The square grows.", "the square grows")).check).toMatchInlineSnapshot(`
    [
      "warning line 48: name the unit",
    ]
  `);
});
