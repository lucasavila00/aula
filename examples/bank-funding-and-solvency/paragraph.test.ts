import { expect, test } from "vitest";
import { defineChapter, defineProject, say, show, type OpenMove } from "@beff/aula";
import { checkChapter } from "@beff/aula/check";

import { theme } from "example-kit";
import { paragraph } from "./paragraph.ts";

/** The findings of `check` on a one-paragraph chapter with these open moves, each under
 * its own say: the paragraph checks run when the chapter is checked. */
async function findings(...moves: OpenMove[]): Promise<string[]> {
  const chapter = defineChapter({
    heading: "A run",
    metaphor: "the balance sheet",
    rows: () => [
      paragraph`a run drains cash.`({ sources: [] }),
      ...moves.flatMap((move) => [say`Savers take their money out of the bank, one after the other.`, move]),
    ],
  });
  const project = defineProject({ title: "A run", theme, chapters: [chapter] });
  return (await checkChapter(project, 1)).diagnostics.map((d) => d.message);
}

test("cash that leaves needs an equal liability or equity change", async () => {
  expect(await findings(show`the cash slice drains``25%`)).toMatchInlineSnapshot(`
    [
      "cash leaves and no liability or equity changes in this paragraph: show the equal change (the accounting rule of the bank project's GUIDE.md)",
    ]
  `);
  expect(await findings(show`the cash slice drains``25%`, show`the deposits block shrinks by the same amount``25%`)).toEqual(
    [],
  );
  expect(await findings(show`the cash slice grows``25%`)).toEqual([]);
});
