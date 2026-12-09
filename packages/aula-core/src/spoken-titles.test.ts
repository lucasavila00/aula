// The title and the headings take a `say` (#499): the cards and the script show the written text,
// and the narrator speaks the reading of each `pronounce`.
import path from "node:path";

import { expect, test } from "vitest";

import {
  checkChapter,
  checkTitle,
  defineChapter,
  defineProject,
  paragraph,
  pronounce,
  readChapter,
  say,
  show,
} from "./index.ts";
import type { Card, ChapterDefinition, Lexicon } from "./index.ts";
import { v8Frames } from "./run.ts";
import { chapterNarration, check, narrationScript, phonemize, scriptMarkdown, type Theme } from "./text.ts";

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

/** Diagnostics name this file by its base name. */
const host = { frames: v8Frames, name: (file: string) => path.basename(file), exists: () => true };

const rows = () => [paragraph(), say`The pipes are old.`, show`a hold``25%`];

/** The chapter text of chapter 1 and the narration script of a one-chapter project. */
function script(chapter: ChapterDefinition, title: Parameters<typeof defineProject>[0]["title"], lexicon?: Lexicon) {
  const project = defineProject({
    id: "video",
    music: false,
    title,
    theme,
    chapters: [chapter],
    ...(lexicon && { lexicon }),
  });
  const read = readChapter(project, 1, { host });
  expect(read.diagnostics).toEqual([]);
  const text = read.value;
  if (text === undefined) throw new Error("the chapter did not read");
  return { project, text, cues: narrationScript(project, [text]) };
}

test("a title and a heading with pronounce show the written text and speak the reading", () => {
  const chapter = defineChapter({
    id: "why-lead-pipes-failed",
    heading: say`Why ${pronounce("lead", { aula: { say: "led" } })} pipes failed`,
    metaphor: "a pipe under a street",
    camera: "off",
    rows,
  });
  const { project, text, cues } = script(
    chapter,
    say`The ${pronounce("GB", { aula: { phonemes: "ɡɹˈAt bɹˈɪtᵊn" } })} story`,
  );
  // The written text: the project, the chapter text, the cues and the script.
  expect(project.title).toBe("The GB story");
  expect(chapter.heading).toBe("Why lead pipes failed");
  expect(text.heading).toBe("Why lead pipes failed");
  expect(cues[0]?.[0]?.text).toBe("The GB story.");
  expect(cues[1]?.[0]?.text).toBe("Why lead pipes failed.");
  expect(scriptMarkdown(project.title, [text])).toContain("# The GB story\n");
  expect(scriptMarkdown(project.title, [text])).toContain("## Why lead pipes failed\n");
  // The spoken words: each pronounce word in misaki's inline form, one word for each written word.
  expect(cues[0]?.[0]?.words).toEqual(["The", "[GB](/ɡɹˈAt bɹˈɪtᵊn/)", "story."]);
  expect(cues[1]?.[0]?.words).toEqual(["Why", `[lead](/${phonemize("led")}/)`, "pipes", "failed."]);
  expect(text.headingSpoken).toBe(`Why [lead](/${phonemize("led")}/) pipes failed`);
});

test("the title card and the chapter card draw the written text", () => {
  const drawn: string[] = [];
  const card: Card = (_s, heading) => {
    drawn.push(heading.title);
  };
  const chapter = defineChapter({
    id: "why-lead-pipes-failed",
    heading: say`Why ${pronounce("lead", { aula: { say: "led" } })} pipes failed`,
    metaphor: "a pipe",
    camera: "off",
    rows,
  });
  const project = defineProject({
    id: "video",
    music: false,
    title: say`The ${pronounce("GB", { aula: { say: "Great Britain" } })} story`,
    theme,
    card,
    chapters: [chapter],
  });
  expect(checkChapter(project, 0, { host }).diagnostics).toEqual([]);
  expect(checkChapter(project, 1, { host }).diagnostics).toEqual([]);
  expect(drawn).toEqual(["The GB story", "Why lead pipes failed"]);
});

test("pronounce comes before the project lexicon in the title and in a heading", () => {
  const lexicon: Lexicon = { aula: { GB: { say: "gigabytes" } } };
  const chapter = defineChapter({
    id: "gb-and-gb",
    heading: say`${pronounce("GB", { aula: { say: "Great Britain" } })} and GB`,
    metaphor: "a map",
    camera: "off",
    rows,
  });
  const { cues } = script(chapter, say`${pronounce("GB", { aula: { say: "Great Britain" } })} and GB`, lexicon);
  const expected = [`[GB](/${phonemize("Great Britain")}/)`, "and", `[GB](/${phonemize("gigabytes")}/).`];
  expect(cues[0]?.[0]?.words).toEqual(expected);
  expect(cues[1]?.[0]?.words).toEqual(expected);
});

test("a heading has the same spoken text and phonemes as the same words in a say row", () => {
  const chapter = defineChapter({
    id: "why-lead-pipes-failed",
    heading: say`Why ${pronounce("lead", { aula: { say: "led" } })} pipes failed.`,
    metaphor: "a pipe",
    camera: "off",
    rows: () => [paragraph(), say`Why ${pronounce("lead", { aula: { say: "led" } })} pipes failed.`, show`a hold``25%`],
  });
  const { cues } = script(chapter, "Pipes");
  const [heading, row] = [cues[1]?.[0], cues[1]?.[1]];
  if (heading === undefined || row === undefined) throw new Error("no cue");
  expect(heading.text).toBe(row.text);
  expect(heading.words).toEqual(row.words);
  expect(phonemize(heading.words.join(" "))).toBe(phonemize(row.words.join(" ")));
});

test("a plain string is one part with no reading, and its script does not change", () => {
  const chapter = defineChapter({ id: "summary", heading: "Summary", metaphor: "a sheet", camera: "off", rows });
  const { project, text, cues } = script(chapter, "Pipes");
  expect(project.titleParts).toEqual([{ text: "Pipes" }]);
  expect(chapter.headingParts).toEqual([{ text: "Summary" }]);
  expect(text.headingSpoken).toBe("Summary");
  expect(cues.map((c) => c.slice(0, 1).map((cue) => [cue.text, cue.words]))).toEqual([
    [["Pipes.", ["Pipes."]]],
    [["Summary.", ["Summary."]]],
  ]);
  // Without titleParts, the title is one plain part.
  expect(narrationScript({ title: "Pipes", ...PAUSES }, [text])).toEqual(cues);
});

test("the word time of a pronounce word of a title and of a heading is on its written word", () => {
  const chapter = defineChapter({
    id: "why-lead-pipes-failed",
    heading: say`Why ${pronounce("lead", { aula: { say: "led" } })} pipes failed`,
    metaphor: "a pipe",
    camera: "off",
    rows,
  });
  const { cues } = script(chapter, say`The ${pronounce("GB", { aula: { say: "Great Britain" } })} story`);
  for (const cue of [cues[0]?.[0], cues[1]?.[0]]) {
    if (cue === undefined) throw new Error("no cue");
    // The narrator gives the start of each word of the cue: word i at second i / 2.
    const starts = Float64Array.from(cue.words, (_, i) => i * 0.5);
    const narration = chapterNarration([cue], [{ samples: 3000, starts }], 1000);
    const first = narration.cues[0]?.speechStartFrame ?? 0;
    expect(narration.cues[0]?.words.map((w) => [w.text, w.startFrame])).toEqual(
      cue.text.split(" ").map((w, i) => [w, first + i * 500]),
    );
  }
});

test("a title or a heading that is not a string or a say does not compile, and is a fault", () => {
  expect(() =>
    defineProject({
      id: "video",
      music: false,
      // @ts-expect-error A show is not a title.
      title: show`a note``25%`,
      chapters: [],
    }),
  ).toThrow("defineProject: the title must be a string or a say");
  expect(() =>
    defineChapter({
      id: "paragraph",
      // @ts-expect-error A paragraph is not a heading.
      heading: paragraph(),
      metaphor: "a sheet",
      camera: "off",
      rows,
    }),
  ).toThrow("defineChapter: the heading must be a string or a say");
});

test("aula check: a bad pronounce of the title is an error at the line of its say", () => {
  const project = defineProject({
    id: "video",
    music: false,
    // The say of the title is on the next line.
    title: say`The ${pronounce("lead pipes", { aula: { say: "led pipes" } })} ${pronounce("GB", { aula: { phonemes: "ɡ/b" } })} ${pronounce("x", { aula: { say: "" } })}`,
    chapters: [],
  });
  const line = 199;
  expect(checkTitle(project, { host }).map((d) => [d.message, d.location?.file, d.location?.line])).toEqual(
    [
      'pronounce: the written part must be one word: "lead pipes"',
      `pronounce: the reading of "GB" has symbols that are not in Kokoro's token table: "/"`,
      'pronounce: the reading of "x" has no phonemes',
    ].map((message) => [message, "spoken-titles.test.ts", line]),
  );
  // A plain string has no problem.
  expect(checkTitle(defineProject({ id: "pipes", music: false, title: "Pipes", chapters: [] }), { host })).toEqual([]);
});

test("aula check: a bad pronounce of a heading is an error at the line of its say", () => {
  const chapter = defineChapter({
    id: "the-lead-pipes-gb",
    // The say of the heading is on the next line.
    heading: say`The ${pronounce("lead pipes", { aula: { say: "led pipes" } })} ${pronounce("GB", { aula: { phonemes: "ɡ/b" } })}`,
    metaphor: "a pipe",
    camera: "off",
    rows,
  });
  const line = 218;
  const project = defineProject({ id: "pipes", music: false, title: "Pipes", theme, chapters: [chapter] });
  const read = readChapter(project, 1, { host });
  expect(read.diagnostics.map((d) => [d.message, d.location?.file, d.location?.line])).toEqual(
    [
      'pronounce: the written part must be one word: "lead pipes"',
      `pronounce: the reading of "GB" has symbols that are not in Kokoro's token table: "/"`,
    ].map((message) => [message, "spoken-titles.test.ts", line]),
  );
});

test("aula check: an empty or unpronounceable title, heading or paragraph is an error at its line", () => {
  const emptyTitle = defineProject({ id: "video", music: false, title: "", chapters: [] });
  const emptyTitleLine = 235;
  expect(checkTitle(emptyTitle, { host }).map((d) => [d.message, d.location?.file, d.location?.line])).toEqual([
    ["defineProject: empty title", "spoken-titles.test.ts", emptyTitleLine],
  ]);

  const dotsTitle = defineProject({ id: "video", music: false, title: "...", chapters: [] });
  const dotsTitleLine = 241;
  expect(checkTitle(dotsTitle, { host }).map((d) => [d.message, d.location?.file, d.location?.line])).toEqual([
    ['defineProject: title "..." has no spoken words', "spoken-titles.test.ts", dotsTitleLine],
  ]);

  const badChapter = defineChapter({
    id: "dots",
    heading: "...",
    metaphor: "a pipe",
    camera: "off",
    rows: () => [paragraph(), say`...`, show`hold``25%`],
  });
  const headingLine = 247;
  const paragraphLine = 252;
  const read = readChapter(
    defineProject({ id: "pipes", music: false, title: "Pipes", theme, chapters: [badChapter] }),
    1,
    { host },
  );
  expect(read.value).toBeDefined();
  expect(
    check(
      read.value ?? {
        heading: "",
        headingSpoken: "",
        headingPlain: [],
        headingReaders: [],
        metaphor: "",
        paragraphs: [],
      },
    ).map((d) => [d.message, d.location?.file, d.location?.line]),
  ).toEqual([
    ['defineChapter: heading "..." has no spoken words', "spoken-titles.test.ts", headingLine],
    ['paragraph "..." has no spoken words', "spoken-titles.test.ts", paragraphLine],
  ]);
});

/** The default pauses, for a script with no project. It is at the end of the file, so the lines
 * that the tests above name do not move. */
const PAUSES = { pauseBetweenParagraphsSeconds: 2, pauseBetweenSentencesSeconds: 1 };
