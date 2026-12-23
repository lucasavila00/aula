import { expect, test } from "vitest";
import { checkChapter, AulaChapter, AulaThumbnail, AulaVideo, m, say, show, type OpenMove, videoRun } from "@beff/aula";

import { paragraph } from "@beff/aula-method";
import { theme } from "../../../examples/example-kit/index.ts";
import { accounting } from "../accounting.ts";
import { lazy, resolvedVideo } from "../../test/test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The findings of the accounting rule of `check` on a one-paragraph chapter with these open
 * moves, each under its own say: the rule runs when the chapter is checked. */
async function findings(...moves: OpenMove[]): Promise<string[]> {
  const chapter = AulaChapter({
    id: "a-run",
    heading: say`A run`,
    metaphor: "the balance sheet",
    camera: "off",
    timeline: () => [
      paragraph`a run drains cash.`({ sources: [] }),
      ...moves.flatMap((move) => [say`Savers take their money out of the bank, one after the other.`, move]),
    ],
  });
  const project = await resolvedVideo(
    AulaVideo({
      id: "a-run",
      music: false,
      title: say`A run`,
      theme: { ...theme, rules: { "bank-accounting-cash": accounting } },
      thumbnail: () =>
        Promise.resolve({
          default: AulaThumbnail((theme) => m.Square({ sideLength: 4, color: theme.picture.accent })),
        }),
      chapters: [lazy(chapter)],
    }),
  );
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
