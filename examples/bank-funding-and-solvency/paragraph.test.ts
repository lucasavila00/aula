import { expect, test } from "vitest";
import { defineChapter, defineProject, readChapter, renderChapter, say, show, type OpenMove } from "@beff/aula";
import { estimateNarration, narrationScript } from "@beff/aula/text";

import { theme } from "example-kit";
import { paragraph } from "./paragraph.ts";

/** The findings of `check` on a one-paragraph recap chapter with these open moves: the paragraph
 * checks run when the chapter is drawn. */
function findings(...moves: OpenMove[]): string[] {
  const chapter = defineChapter({
    heading: "A run",
    metaphor: "the balance sheet",
    rows: () => [
      paragraph`a run drains cash.`({ sources: ["recap"] }),
      say`Savers take their money out of the bank, one after the other.`,
      ...moves,
    ],
  });
  const project = defineProject({ title: "A run", theme, chapters: [chapter] });
  const read = readChapter(project, 1);
  if (read.value === undefined) throw new Error("the chapter did not read");
  const narration = estimateNarration(narrationScript(project.title, [read.value])[1] ?? []);
  return renderChapter(project, 1, { narration, lint: true }).diagnostics.map((d) => d.message);
}

test("cash that leaves needs an equal liability or equity change", () => {
  expect(findings(show`the cash slice drains`)).toMatchInlineSnapshot(`
    [
      "cash leaves and no liability or equity changes in this paragraph: show the equal change (the accounting rule of the bank project's GUIDE.md)",
    ]
  `);
  expect(findings(show`the cash slice drains`, show`the deposits block shrinks by the same amount`)).toEqual([]);
  expect(findings(show`the cash slice grows`)).toEqual([]);
});
