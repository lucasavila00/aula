import { expect, test } from "vitest";
import { parse } from "yaml";

import type { ChapterText } from "aula-engine";

import { escapeMarkdown, llmsTxt, paragraphText, videoMarkdown } from "../src/markdown.ts";

type Listed = Parameters<typeof llmsTxt>[0]["series"][number]["videos"];

/** The site "My Course" of one series with the videos `videos`. */
const course = (videos: Listed) => ({
  root: "series" as const,
  title: "My Course",
  series: [{ title: "Course", videos }],
});

// The Markdown of a video (#1263) and `llms.txt` of a site: pure functions of the chapter texts.

const at = { file: "a.ts", line: 1, col: 1 };

/** A paragraph with the `say` rows `says` and the notes `notes`. */
const paragraph = (says: string[], notes: Record<string, string[]>): ChapterText["paragraphs"][number] => ({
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

test("the text of a paragraph: the written words of its say rows; the notes for the author are not in it", () => {
  const text = paragraphText(
    paragraph(["Rates rise."], {
      mechanism: ["the bank sells bonds"],
      sources: ["https://example.org/rates", "/home/maker/notes/rates.md"],
    }),
  );
  expect(text).toBe("Rates rise.");
  expect(text).not.toContain("the bank sells bonds");
  expect(text).not.toContain("example.org");
  expect(text).not.toContain("rates.md");
  // The spoken words are not the written ones: two rows join with one space.
  expect(paragraphText(paragraph(["A dot", "appears."], {}))).toBe("A dot appears.");
});

test("the Markdown: the title as #, a numbered ## per chapter, one paragraph per paragraph, in order", () => {
  expect(
    videoMarkdown(
      "Start Here",
      [
        chapter("A dot appears", [paragraph(["A dot", "appears."], {}), paragraph(["Then it moves."], {})]),
        chapter("Empty", []),
      ],
      null,
    ),
  ).toBe("# Start Here\n\n## 1. A dot appears\n\nA dot appears.\n\nThen it moves.\n\n## 2. Empty\n");
});

test("the notice of a video is in the YAML front matter of its Markdown, not a bare first line (#1346)", () => {
  // The title and notice of the fixture `packages/aula-cli/test/fixtures/notice` (its
  // `index.md` is this Markdown): the file starts with the front matter, then its `#` title.
  expect(
    videoMarkdown(
      "A video with a notice",
      [chapter("A dot appears", [paragraph(["A dot appears."], {})])],
      "Confidential — do not share",
    ),
  ).toBe(
    '---\ntitle: "A video with a notice"\nnotice: "Confidential — do not share"\n---\n\n# A video with a notice\n\n## 1. A dot appears\n\nA dot appears.\n',
  );
  // A YAML reader reads the title and the notice back, also with `:`, `"` and `#` in them: each
  // value is a double-quoted string with `\` and `"` escaped (#1346).
  const title = 'A "quoted": title #1 \\ draft';
  const notice = 'Internal: do "not" share #1 \\copy';
  const markdown = videoMarkdown(title, [chapter("A dot appears", [paragraph(["A dot appears."], {})])], notice);
  expect(parse(markdown.slice(4, markdown.indexOf("\n---\n")))).toEqual({ title, notice });
  // No notice: no front matter, the file starts with the `#` title, as before (#1346).
  expect(videoMarkdown(title, [chapter("A dot appears", [paragraph(["A dot appears."], {})])], null)).toBe(
    '# A "quoted": title \\#1 \\\\ draft\n\n## 1. A dot appears\n\nA dot appears.\n',
  );
});

test("llms.txt: a notice that every video shares is a > Notice: blockquote under the title (#1347)", () => {
  expect(
    llmsTxt(
      course([
        { id: "start-here", title: "Start Here", notice: "Confidential — do not share" },
        { id: "next", title: "Next", notice: "Confidential — do not share" },
      ]),
    ),
  ).toBe(
    "# My Course\n\n> Notice: Confidential — do not share\n\n- [Start Here](start-here/index.md)\n- [Next](next/index.md)\n",
  );
});

test("llms.txt: notices that are not all the same are marked after their link (#1347)", () => {
  expect(
    llmsTxt(
      course([
        { id: "start-here", title: "Start Here", notice: "Confidential — do not share" },
        { id: "next", title: "Next", notice: null },
        { id: "third", title: "Third", notice: "Draft *1*" },
      ]),
    ),
  ).toBe(
    "# My Course\n\n- [Start Here](start-here/index.md): Notice: Confidential — do not share\n- [Next](next/index.md)\n- [Third](third/index.md): Notice: Draft \\*1\\*\n",
  );
});

test("the Markdown marks of the words are escaped", () => {
  expect(escapeMarkdown("2 * 3 = 6")).toBe("2 \\* 3 = 6");
  expect(escapeMarkdown("#tag _x_ [a](b) `c` \\d >q |p| ~s~")).toBe(
    "\\#tag \\_x\\_ \\[a\\](b) \\`c\\` \\\\d \\>q \\|p\\| \\~s\\~",
  );
  // A list or ordered-list start of a line would not read as words.
  expect(escapeMarkdown("- one")).toBe("\\- one");
  expect(escapeMarkdown("1. one")).toBe("1\\. one");
  expect(videoMarkdown("T *x*", [chapter("H [y]", [paragraph(["a_b."], {})])], null)).toBe(
    "# T \\*x\\*\n\n## 1. H \\[y\\]\n\na\\_b.\n",
  );
});

test("llms.txt: the site title as #, one row per video in list order linking its index.md", () => {
  expect(
    llmsTxt(
      course([
        { id: "start-here", title: "Start Here" },
        { id: "next steps", title: "Next *Steps*" },
      ]),
    ),
  ).toBe("# My Course\n\n- [Start Here](start-here/index.md)\n- [Next \\*Steps\\*](next%20steps/index.md)\n");
});

test("llms.txt of a library: the videos under the title of each series, as ## headings (#1642)", () => {
  expect(
    llmsTxt({
      root: "library",
      title: "My Course",
      series: [
        { title: "Basics", videos: [{ id: "a", title: "A" }] },
        { title: "More *x*", videos: [{ id: "b", title: "B" }] },
      ],
    }),
  ).toBe("# My Course\n\n## Basics\n\n- [A](a/index.md)\n\n## More \\*x\\*\n\n- [B](b/index.md)\n");
});
