import { expect, test } from "vitest";

import { AulaChapter, AulaVideo, m, paragraph, readChapter, say, show } from "@beff/aula-core";
import { estimateNarration, narrationScript, type ThemePart } from "@beff/aula-core/text";
import { resolvedVideo } from "@beff/aula-core/test-inputs";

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
test("the estimated narration pauses after each cue as the narration does", () => {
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
  const project = resolvedVideo(
    AulaVideo({ id: "banks", music: false, title: say`Banks`, theme, chapters: [chapter] }),
  );
  // The estimate is from the text only.
  const { value: text } = readChapter(project, 1, {});
  if (text == null) throw new Error("the chapter did not read");
  const chapters = narrationScript({ titleParts: [{ text: "Banks" }], theme: m.theme, language: "en" }, [text]).map(
    (cues) => estimateNarration(cues, "en").cues,
  );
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
