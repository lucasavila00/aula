import { expect, test } from "vitest";

import type { ChapterText } from "@beff/aula-core/text";

import { escapeMarkdown, llmsTxt, videoMarkdown } from "./markdown.ts";

// The Markdown of a video (#1263) and `llms.txt` of a site: pure functions of the chapter texts.

const at = { file: "a.ts", line: 1, col: 1 };

/** A paragraph with the `say` rows `says`. */
const paragraph = (says: string[]): ChapterText["paragraphs"][number] => ({
  notes: [],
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

test("the Markdown: the title as #, a numbered ## per chapter, one paragraph per paragraph, in order", () => {
  expect(
    videoMarkdown("Start Here", [
      chapter("A dot appears", [paragraph(["A dot", "appears."]), paragraph(["Then it moves."])]),
      chapter("Empty", []),
    ]),
  ).toBe("# Start Here\n\n## 1. A dot appears\n\nA dot appears.\n\nThen it moves.\n\n## 2. Empty\n");
});

test("the Markdown marks of the words are escaped", () => {
  expect(escapeMarkdown("2 * 3 = 6")).toBe("2 \\* 3 = 6");
  expect(escapeMarkdown("#tag _x_ [a](b) `c` \\d >q |p| ~s~")).toBe(
    "\\#tag \\_x\\_ \\[a\\](b) \\`c\\` \\\\d \\>q \\|p\\| \\~s\\~",
  );
  // A list or ordered-list start of a line would not read as words.
  expect(escapeMarkdown("- one")).toBe("\\- one");
  expect(escapeMarkdown("1. one")).toBe("1\\. one");
  expect(videoMarkdown("T *x*", [chapter("H [y]", [paragraph(["a_b."])])])).toBe(
    "# T \\*x\\*\n\n## 1. H \\[y\\]\n\na\\_b.\n",
  );
});

test("llms.txt: the site title as #, one row per video in list order linking its index.md", () => {
  expect(
    llmsTxt("My Course", [
      { id: "start-here", title: "Start Here" },
      { id: "next steps", title: "Next *Steps*" },
    ]),
  ).toBe("# My Course\n\n- [Start Here](start-here/index.md)\n- [Next \\*Steps\\*](next%20steps/index.md)\n");
});
