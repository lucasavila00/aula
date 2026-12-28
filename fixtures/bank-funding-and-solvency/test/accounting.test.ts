import { expect, test } from "vitest";
import { checkChapter, AulaChapter, say, show, type OpenMove, videoRun } from "@beff/aula";

import { paragraph } from "@beff/aula-method";
import { accounting } from "../accounting.ts";
import { resolvedVideo } from "@beff/aula/test";
import { pageEngine } from "aula-engine/test";

/** The findings of the accounting rule of `check` on a one-paragraph chapter with these open
 * moves, each under its own say: the rule runs when the chapter is checked. */
async function findings(...moves: OpenMove[]): Promise<string[]> {
  const chapter = AulaChapter({
    id: "a-run",
    heading: say`A run`,
    metaphor: "the balance sheet",
    ambientMotion: "off",
    timeline: () => [
      paragraph`a run drains cash.`({ sources: [] }),
      ...moves.flatMap((move) => [say`Savers take their money out of the bank, one after the other.`, move]),
    ],
  });
  const project = await resolvedVideo({
    title: "A run",
    theme: { rules: { "bank-accounting-cash": accounting } },
    chapters: [chapter],
  });
  return checkChapter(project, 1, {}).diagnostics.map((d) => d.message);
}

test("cash that leaves needs an equal liability or equity change", async () => {
  await using run = await videoRun(await pageEngine());
  expect(await findings(show`the cash slice drains``25%`)).toMatchInlineSnapshot(`
    [
      "cash leaves and no liability or equity changes in this paragraph: show the equal change (the accounting rule of the bank project's GUIDE.md)",
    ]
  `);
  expect(
    await findings(show`the cash slice drains``25%`, show`the deposits block shrinks by the same amount``25%`),
  ).toEqual([]);
  expect(await findings(show`the cash slice grows``25%`)).toEqual([]);
});
