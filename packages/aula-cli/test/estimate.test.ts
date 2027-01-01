import { expect, test } from "vitest";

import { AulaChapter, AulaIntro, paragraph, say, show } from "@beff/aula";
import { readChapter, videoRun } from "@beff/aula/commands";
import { estimateNarration } from "aula-engine";
import type { ThemePart } from "@beff/aula";
import { resolvedVideo, textOf } from "@beff/aula/test";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

const theme: ThemePart = {
  picture: {
    background: "#000000",
    heading: "#FFFFFF",
    accent: "#FFFF00",
    noticeColor: "#888888",
    headingSize: 52,
    kickerSize: 20,
    noticeSize: 16,
  },
};

// The estimate keeps the narration's silences: a chapter starts with its first word, then a
// pause after a heading (1.0 s) and a paragraph (1.0 s), at least 1.5 s at the end of a chapter
// (the intro is a chapter, so 1.5 s after the title), none after the last cue. Frames are
// hundredths of a second.
test("the estimated narration pauses after each cue as the narration does", async () => {
  await using _run = await videoRun(await pageEngine());
  const chapter = AulaChapter({
    id: "a-bank",
    heading: say`A bank`,
    metaphor: "the sheet",
    ambientMotion: "off",
    timeline: () => [
      paragraph({}, {}),
      say`A bank owns loans.`,
      show`the sheet appears``25%`(() => {}),
      paragraph({}, {}),
      say`It owes deposits.`,
      show`a deposits block slides in``25%`(() => {}),
    ],
  });
  const project = await resolvedVideo({ title: "Banks", theme, chapters: [chapter] });
  // The estimate is from the text only.
  const { value: text } = readChapter(project, 1, {});
  if (text == null) throw new Error("the chapter did not read");
  const chapters = [0, 1].map((index) => estimateNarration(tested, project, [textOf(project, 0), text], index).cues);
  expect(chapters.map((cues) => cues.map((c) => `${String(c.speechStart)}-${String(c.end)} ${c.text}`)))
    .toMatchInlineSnapshot(`
      [
        [
          "0-34 Banks.",
        ],
        [
          "0-40 A bank.",
          "190-292 A bank owns loans.",
          "492-589 It owes deposits.",
        ],
      ]
    `);
});

test("the hook of the intro comes 1 second after the last word of the title", async () => {
  await using _run = await videoRun(await pageEngine());
  const intro = AulaIntro({
    metaphor: "the sheet",
    ambientMotion: "off",
    timeline: () => [paragraph({}, {}), say`A bank can close in one day.`, show`the sheet appears``25%`(() => {})],
  });
  const project = await resolvedVideo({ title: "Banks", theme, intro });
  const [title, hook] = estimateNarration(tested, project, [textOf(project, 0)], 0).cues;
  expect([title?.text, hook?.text]).toEqual(["Banks.", "A bank can close in one day."]);
  expect((hook?.speechStart ?? 0) - (title?.end ?? 0)).toBe(100);
});

// The estimate speaks at the rate of the cue's language: 17.6 characters a second in English,
// 15.2 in pt-BR (#1429) and 15.8 in es (#1418), the constants of crates/aula-script/src/narration.rs.
// The paragraph cue has 18 characters and one sentence, so its length in frames (hundredths of a
// second) is the rounded characters over the rate: 102, 118 and 114. This pins the branch per
// language with no model run.
test("the estimate of a paragraph cue speaks at the rate of its language", async () => {
  await using _run = await videoRun(await pageEngine());
  const chapter = AulaChapter({
    id: "a-bank",
    heading: say`A bank`,
    metaphor: "the sheet",
    ambientMotion: "off",
    timeline: () => [paragraph({}, {}), say`A bank owns loans.`, show`the sheet appears``25%`(() => {})],
  });
  const project = await resolvedVideo({ title: "Banks", theme, chapters: [chapter] });
  const { value: text } = readChapter(project, 1, {});
  if (text == null) throw new Error("the chapter did not read");
  for (const [language, frames] of [
    ["en", 102],
    ["pt-BR", 118],
    ["es", 114],
  ] as const) {
    const estimate = estimateNarration(tested, { ...project, language }, [textOf(project, 0), text], 1);
    const paragraphCue = estimate.cues[1];
    if (paragraphCue == null) throw new Error(`no paragraph cue in ${language}`);
    expect(paragraphCue.text).toBe("A bank owns loans.");
    expect(paragraphCue.end - paragraphCue.speechStart).toBe(frames);
  }
});
