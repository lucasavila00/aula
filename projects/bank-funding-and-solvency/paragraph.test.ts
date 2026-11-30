import { expect, test } from "vitest";
import { defineChapter, defineProject, readChapter, say, show, type OpenMove } from "@beff/aula";

import { theme } from "example-kit";
import { paragraph } from "./paragraph.ts";

/** The findings of `check` on a one-paragraph recap chapter with these open moves. */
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
  const read = readChapter(defineProject({ title: "A run", chapters: [chapter] }), 1, { theme });
  return read.diagnostics.map((d) => d.message);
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
