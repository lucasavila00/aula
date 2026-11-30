import { expect, test } from "vitest";
import { defineChapter, defineProject, readChapter, say, show } from "@beff/lonim";

import { kit, theme } from "./index.ts";

/** The findings of `check` on a one-paragraph recap chapter with these notes. */
function findings(...notes: string[]): string[] {
  const chapter = defineChapter({
    heading: "A run",
    metaphor: "the balance sheet",
    rows: () => [
      kit.paragraph({ sources: ["recap"], mechanism: "a run drains cash.", labels: [] }),
      say("Savers take their money out of the bank, one after the other."),
      ...notes.map((note) => show(note)),
    ],
  });
  const read = readChapter(defineProject({ title: "A run", article: "", chapters: [chapter] }), 1, { theme });
  return read.diagnostics.map((d) => d.message);
}

test("cash that leaves needs an equal liability or equity change", () => {
  expect(findings("the cash slice drains")).toMatchInlineSnapshot(`
    [
      "cash leaves and no liability or equity changes in this paragraph: show the equal change (the accounting rule of the example kit's GUIDE.md)",
    ]
  `);
  expect(findings("the cash slice drains", "the deposits block shrinks by the same amount")).toEqual([]);
  expect(findings("the cash slice grows")).toEqual([]);
});
