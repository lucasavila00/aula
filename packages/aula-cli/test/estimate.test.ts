import { expect, test } from "vitest";

import { AulaChapter, AulaThumbnail, AulaVideo, m, paragraph, readChapter, say, show, videoRun } from "@beff/aula";
import { estimateNarration, getG2pMemoized, narrationScript } from "aula-engine";
import type { ThemePart } from "@beff/aula";
import { lazy, resolvedVideo } from "./test-inputs.ts";
import { nodeEngine } from "@beff/aula/node";

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());

const theme: ThemePart = {
  picture: {
    background: "#000000",
    heading: "#FFFFFF",
    accent: "#FFFF00",
    docked: "#888888",
    headingSize: 52,
    kickerSize: 20,
    dockedSize: 24,
    numberSize: 16,
  },
};

// The estimate keeps the narration's silences: a chapter starts with its first word, then a
// pause after a heading (1.0 s) and a paragraph (1.0 s), at least 1.5 s at the end of a chapter
// (the title card is a chapter, so 1.5 s after the title), none after the last cue. Frames are
// hundredths of a second.
test("the estimated narration pauses after each cue as the narration does", async () => {
  await using run = await videoRun(await nodeEngine());
  const chapter = AulaChapter({
    id: "a-bank",
    heading: say`A bank`,
    metaphor: "the sheet",
    camera: "off",
    timeline: () => [
      paragraph({}, {}),
      say`A bank owns loans.`,
      show`the sheet appears``25%`(() => {}),
      paragraph({}, {}),
      say`It owes deposits.`,
      show`a deposits block slides in``25%`(() => {}),
    ],
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "banks",
      music: false,
      title: say`Banks`,
      theme,
      chapters: [lazy(chapter)],
    }),
  );
  // The estimate is from the text only.
  const { value: text } = readChapter(project, 1, {});
  if (text == null) throw new Error("the chapter did not read");
  const chapters = narrationScript(engine, { titleParts: [{ text: "Banks" }], theme: m.theme, language: "en" }, [
    text,
  ]).map((cues) => estimateNarration(engine, cues, "en").cues);
  expect(chapters.map((cues) => cues.map((c) => `${String(c.startFrame)}-${String(c.endFrame)} ${c.text}`)))
    .toMatchInlineSnapshot(`
      [
        [
          "0-31 Banks.",
        ],
        [
          "0-36 A bank.",
          "186-278 A bank owns loans.",
          "478-565 It owes deposits.",
        ],
      ]
    `);
});

// The estimate speaks at the rate of the cue's language: 19.5 characters a second in English,
// 15.7 in pt-BR (#1429) and 15.6 in es (#1418), the constants of crates/aula-engine/src/text.rs.
// The paragraph cue has 18 characters and one sentence, so its length in frames (hundredths of a
// second) is the rounded characters over the rate: 92, 115 and 115. This pins the branch per
// language with no model run; `estimate-rate.test.ts` of dev-scripts measures the English rate
// against the narrator's clock on each run.
test("the estimate of a paragraph cue speaks at the rate of its language", async () => {
  await using run = await videoRun(await nodeEngine());
  const chapter = AulaChapter({
    id: "a-bank",
    heading: say`A bank`,
    metaphor: "the sheet",
    camera: "off",
    timeline: () => [paragraph({}, {}), say`A bank owns loans.`, show`the sheet appears``25%`(() => {})],
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "banks",
      music: false,
      title: say`Banks`,
      theme,
      chapters: [lazy(chapter)],
    }),
  );
  const { value: text } = readChapter(project, 1, {});
  if (text == null) throw new Error("the chapter did not read");
  for (const [language, frames] of [
    ["en", 92],
    ["pt-BR", 115],
    ["es", 115],
  ] as const) {
    const chapters = narrationScript(engine, { titleParts: [{ text: "Banks" }], theme: m.theme, language }, [text]);
    const estimate = estimateNarration(engine, chapters[1] ?? [], language);
    const paragraphCue = estimate.cues[1];
    if (paragraphCue == null) throw new Error(`no paragraph cue in ${language}`);
    expect(paragraphCue.text).toBe("A bank owns loans.");
    expect(paragraphCue.endFrame - paragraphCue.startFrame).toBe(frames);
  }
});
