import { expect, test } from "vitest";

import type { ChapterText } from "@beff/aula-core/text";

import { articleData, articleTitles } from "./article.ts";
import type { PlayerTheme } from "./video-types.ts";

// The data of the article of a video (#1261, #1281): `<video>/article.json`, which the app renders.

const at = { file: "a.ts", line: 1, col: 1 };

/** A paragraph with the `say` rows `says` and the notes `notes`. */
const paragraph = (says: string[], notes: Record<string, string[]> = {}): ChapterText["paragraphs"][number] => ({
  notes: Object.entries(notes).map(([key, values]) => ({ key, values })),
  says: says.map((text) => ({ place: at, text, spoken: text.toUpperCase(), plain: [], readers: [] })),
  moves: [],
  embeds: [],
});

/** A chapter with the heading `heading` and the paragraphs `paragraphs`. */
const chapter = (heading: string, paragraphs: ChapterText["paragraphs"]): ChapterText => ({
  heading,
  headingSpoken: heading,
  headingPlain: [],
  headingReaders: [],
  metaphor: "",
  paragraphs,
});

const THEME: PlayerTheme = {
  narrator: "aula/aula",
  captions: { on: true, size: "medium", position: "bottom", colors: "white-on-dark" },
  pauses: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
  mode: "dark",
  page: { accent: { light: "#0B57D0", dark: "#8AB4F8" }, article: true },
  background: "#0F1318",
};

test("the article: the title, then for each chapter its heading and the written words of each paragraph", () => {
  const data = articleData(
    "Start <Here>",
    [
      chapter("The <bundle>", [paragraph(["A dot", "appears & stays."]), paragraph(["Then it moves."])]),
      chapter("Empty", []),
    ],
    THEME,
  );
  expect(data).toEqual({
    title: "Start <Here>",
    chapters: [
      { heading: "The <bundle>", paragraphs: ["A dot appears & stays.", "Then it moves."] },
      { heading: "Empty", paragraphs: [] },
    ],
    theme: THEME,
  });
  // The rows of the side column: the title card first, as in the player.
  expect(articleTitles(data)).toEqual(["Start <Here>", "The <bundle>", "Empty"]);
});

test("the notes for the author are not in the article: no sources and no mechanism", () => {
  const data = articleData(
    "V",
    [
      chapter("One", [
        paragraph(["Rates rise."], {
          mechanism: ["the bank sells bonds"],
          sources: ["https://example.org/rates", "/home/maker/notes/rates.md"],
        }),
      ]),
    ],
    THEME,
  );
  const text = JSON.stringify(data.chapters);
  expect(data.chapters[0]?.paragraphs).toEqual(["Rates rise."]);
  expect(text).not.toContain("the bank sells bonds");
  expect(text).not.toContain("example.org");
  expect(text).not.toContain("rates.md");
});
