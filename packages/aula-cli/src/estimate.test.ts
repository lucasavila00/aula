import { expect, test } from "vitest";

import { defineChapter, defineProject, paragraph, readChapter, say, show } from "@beff/aula";
import { estimateNarration, type Theme } from "@beff/aula/text";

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

// The estimate keeps the narration's silences: a lead-in before the title (0.8 s) and each
// heading (1.4 s), then a pause after the title (1.7 s), a heading (1.1 s) and a paragraph
// (0.25 s), none after the last cue. A cue starts before its lead-in. Frames are hundredths of a
// second.
test("the estimated narration pauses after each cue as the narration does", () => {
  const chapter = defineChapter({
    heading: "A bank",
    metaphor: "the sheet",
    rows: () => [
      paragraph(),
      say`A bank owns loans.`,
      show`the sheet appears`(() => {}),
      paragraph(),
      say`It owes deposits.`,
      show`a deposits block slides in`(() => {}),
    ],
  });
  const project = defineProject({ title: "Banks", theme, chapters: [chapter] });
  // The estimate is from the text only.
  const { value: text } = readChapter(project, 1);
  if (text === undefined) throw new Error("the chapter did not read");
  const parsed: unknown = JSON.parse(estimateNarration("Banks", [text]));
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the engine's narration JSON
  const { cues } = parsed as { cues: { text: string; start_frame: number; end_frame: number }[] };
  expect(cues.map((c) => `${String(c.start_frame)}-${String(c.end_frame)} ${c.text}`)).toMatchInlineSnapshot(`
    [
      "0-118 Banks.",
      "288-473 A bank.",
      "583-686 A bank owns loans.",
      "711-809 It owes deposits.",
    ]
  `);
});
