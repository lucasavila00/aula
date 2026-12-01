// The rows as tagged templates: the types, the text errors, and the notes that `timeline` prints.
import path from "node:path";

import { expect, expectTypeOf, test } from "vitest";

import { defineChapter, defineProject, paragraph, readChapter, say, show, type OpenMove, type Row } from "./index.ts";
import { v8Frames } from "./run.ts";
import { estimateNarration, narrationScript, timeline, type Theme } from "./text.ts";

const theme: Theme = {
  background: "#000000",
  heading: "#FFFFFF",
  accent: "#FFFF00",
  docked: "#888888",
  headingSize: 52,
  kickerSize: 20,
  dockedSize: 24,
  numberSize: 16,
};

/** Diagnostics name this file by its base name. */
const host = { frames: v8Frames, name: (file: string) => path.basename(file) };

/** Reads a one-chapter project with these rows. The snapshots below have the line numbers of
 * this file. */
const read = (rows: () => Row[]) => {
  const chapter = defineChapter({ heading: "Rows", metaphor: "a sheet", rows });
  const project = defineProject({ title: "Rows", theme, chapters: [chapter] });
  const options = { host };
  // The chapter reads here.
  const result = readChapter(project, 1, options);
  return result;
};

/** The first diagnostic of reading these rows, as `file:line: message`. */
const failure = (rows: () => Row[]): string => {
  const d = read(rows).diagnostics[0];
  return `${d?.location?.file ?? ""}:${String(d?.location?.line)}: ${d?.message ?? ""}`;
};

test("the tags take only a template", () => {
  expectTypeOf(say).parameters.toEqualTypeOf<[TemplateStringsArray]>();
  expectTypeOf(show).parameters.toEqualTypeOf<[TemplateStringsArray]>();
  expectTypeOf(show`a note`).toEqualTypeOf<OpenMove>();
  expectTypeOf(show`a note`(() => {})).toEqualTypeOf<Row>();
  const n = 4;
  // @ts-expect-error a string is not a template
  expect(() => say("a plain string")).toThrow("say: write the text as it is");
  // @ts-expect-error a `${…}` is a second argument
  expect(() => say`the area is ${n}`).toThrowErrorMatchingInlineSnapshot(
    `[AulaError: say: write the text as it is, with no \${…}]`,
  );
  // @ts-expect-error the move goes to the open move, not to show
  expect(() => show("a note", () => {})).toThrow("show: write the text as it is");
});

test("a line break in the text is an error at the row", () => {
  expect(failure(() => [paragraph(), say`one\ntwo`])).toMatchInlineSnapshot(
    `"rows.test.ts:57: say: write the text on one line"`,
  );
  expect(failure(() => [paragraph(), say`ok`, show`one\rtwo`])).toMatchInlineSnapshot(
    `"rows.test.ts:60: show: write the text on one line"`,
  );
});

test("reading the text runs no move, and each row has the line of its call", () => {
  let moves = 0;
  const text = read(() => [
    paragraph(),
    say`A square, "one" and 'two'.`,
    show`it fades in`(() => {
      moves += 1;
    }),
    show`it holds`,
  ]).value;
  expect(moves).toBe(0);
  // Vitest transforms the module, so the lines are counted from the paragraph row.
  const first = text?.paragraphs[0]?.place?.line ?? 0;
  const lines = text?.paragraphs.flatMap((p) => [
    ...p.says.map((s) => `+${String(s.place.line - first)} say ${s.text}`),
    ...p.moves.map((m) => `+${String(m.place.line - first)} ${m.done ? "show" : "open"} ${m.note}`),
  ]);
  expect(lines).toMatchInlineSnapshot(`
    [
      "+1 say A square, "one" and 'two'.",
      "+2 show it fades in",
      "+5 open it holds",
    ]
  `);
});

// Vitest transforms the module, so the lines of the timeline are lines of the transformed module.
test("timeline prints the chapter file and the notes under each paragraph", () => {
  const text = read(() => [
    paragraph({ mechanism: "a square tiles the plane.", sources: ["notes/a.md", "notes/b.md"] }),
    say`A square with sides of one unit has an area of one.`,
    show`a unit square fades in`(() => {}),
    paragraph(),
    say`So.`,
    show`it holds`,
  ]).value;
  if (text === undefined) throw new Error("the chapter did not read");
  expect(timeline(estimateNarration(narrationScript("Rows", [text])[1] ?? []), text)).toMatchInlineSnapshot(`
    [
      "Rows (6.2 s)  rows.test.ts",
      "   91    2.8s paragraph",
      "        mechanism: a square tiles the plane.",
      "        sources: notes/a.md, notes/b.md",
      "   95    2.8s   say  A square with sides of one unit has an area of one.",
      "   96    2.8s   show a unit square fades in",
      "   97    6.0s paragraph",
      "   98    6.0s   say  So.",
      "   99    6.0s   open it holds",
    ]
  `);
});
