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
import { chapterNarration, narrationScript, phonemize, scriptMarkdown, type Theme } from "./text.ts";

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
  const project = defineProject({ title, theme, chapters: [chapter], ...(lexicon && { lexicon }) });
  const read = readChapter(project, 1, { host });
  expect(read.diagnostics).toEqual([]);
  const text = read.value;
  if (text === undefined) throw new Error("the chapter did not read");
  return { project, text, cues: narrationScript(project, [text]) };
}

test("a title and a heading with pronounce show the written text and speak the reading", () => {
  const chapter = defineChapter({
    heading: say`Why ${pronounce("lead", { say: "led" })} pipes failed`,
    metaphor: "a pipe under a street",
    rows,
  });
  const { project, text, cues } = script(chapter, say`The ${pronounce("GB", { phonemes: "ɡɹˈAt bɹˈɪtᵊn" })} story`);
  // The written text: the project, the chapter text, the cues and the script.
  expect(project.title).toBe("The GB story");
  expect(chapter.heading).toBe("Why lead pipes failed");
  expect(text.heading).toBe("Why lead pipes failed");
  expect(cues[0]?.[0]?.text).toBe("The GB story.");
  expect(cues[1]?.[0]?.text).toBe("Why lead pipes failed.");
  expect(scriptMarkdown(project.title, [text])).toContain("# The GB story\n");
  expect(scriptMarkdown(project.title, [text])).toContain("## Why lead pipes failed\n");
  // The spoken text: each pronounce word in misaki's inline form.
  expect(cues[0]?.[0]?.spoken).toBe("The [GB](/ɡɹˈAt bɹˈɪtᵊn/) story.");
  expect(cues[1]?.[0]?.spoken).toBe(`Why [lead](/${phonemize("led")}/) pipes failed.`);
  expect(text.headingSpoken).toBe(`Why [lead](/${phonemize("led")}/) pipes failed`);
});

test("the title card and the chapter card draw the written text", () => {
  const drawn: string[] = [];
  const card: Card = (_s, heading) => {
    drawn.push(heading.title);
  };
  const chapter = defineChapter({
    heading: say`Why ${pronounce("lead", { say: "led" })} pipes failed`,
    metaphor: "a pipe",
    rows,
  });
  const project = defineProject({
    title: say`The ${pronounce("GB", { say: "Great Britain" })} story`,
    theme,
    card,
    chapters: [chapter],
  });
  expect(checkChapter(project, 0, { host }).diagnostics).toEqual([]);
  expect(checkChapter(project, 1, { host }).diagnostics).toEqual([]);
  expect(drawn).toEqual(["The GB story", "Why lead pipes failed"]);
});

test("pronounce comes before the project lexicon in the title and in a heading", () => {
  const lexicon: Lexicon = { GB: { say: "gigabytes" } };
  const chapter = defineChapter({
    heading: say`${pronounce("GB", { say: "Great Britain" })} and GB`,
    metaphor: "a map",
    rows,
  });
  const { cues } = script(chapter, say`${pronounce("GB", { say: "Great Britain" })} and GB`, lexicon);
  const expected = `[GB](/${phonemize("Great Britain")}/) and [GB](/${phonemize("gigabytes")}/).`;
  expect(cues[0]?.[0]?.spoken).toBe(expected);
  expect(cues[1]?.[0]?.spoken).toBe(expected);
});

test("a heading has the same spoken text and phonemes as the same words in a say row", () => {
  const chapter = defineChapter({
    heading: say`Why ${pronounce("lead", { say: "led" })} pipes failed.`,
    metaphor: "a pipe",
    rows: () => [paragraph(), say`Why ${pronounce("lead", { say: "led" })} pipes failed.`, show`a hold``25%`],
  });
  const { cues } = script(chapter, "Pipes");
  const [heading, row] = [cues[1]?.[0], cues[1]?.[1]];
  if (heading === undefined || row === undefined) throw new Error("no cue");
  expect(heading.text).toBe(row.text);
  expect(heading.spoken).toBe(row.spoken);
  expect(phonemize(heading.spoken)).toBe(phonemize(row.spoken));
});

test("a plain string is one part with no reading, and its script does not change", () => {
  const chapter = defineChapter({ heading: "Summary", metaphor: "a sheet", rows });
  const { project, text, cues } = script(chapter, "Pipes");
  expect(project.titleParts).toEqual([{ text: "Pipes" }]);
  expect(chapter.headingParts).toEqual([{ text: "Summary" }]);
  expect(text.headingSpoken).toBe("Summary");
  expect(cues.map((c) => c.slice(0, 1).map((cue) => [cue.text, cue.spoken]))).toEqual([
    [["Pipes.", "Pipes."]],
    [["Summary.", "Summary."]],
  ]);
  // Without titleParts, the title is one plain part.
  expect(narrationScript({ title: "Pipes" }, [text])).toEqual(cues);
});

test("the word time of a pronounce word of a title and of a heading is on its written word", () => {
  const chapter = defineChapter({
    heading: say`Why ${pronounce("lead", { say: "led" })} pipes failed`,
    metaphor: "a pipe",
    rows,
  });
  const { cues } = script(chapter, say`The ${pronounce("GB", { say: "Great Britain" })} story`);
  for (const cue of [cues[0]?.[0], cues[1]?.[0]]) {
    if (cue === undefined) throw new Error("no cue");
    // The narrator's words, on the spoken text: an inline form is one word.
    const spoken = cue.spoken.split(" ").reduce<string[]>((words, w) => {
      const last = words.at(-1);
      // A space in the phonemes of an inline form stays in its word.
      if (last !== undefined && last.includes("](/") && !last.includes("/)")) words[words.length - 1] = `${last} ${w}`;
      else words.push(w);
      return words;
    }, []);
    const said = spoken.map((text, i) => ({ text, char: cue.spoken.indexOf(text), start: i * 0.5 }));
    const narration = chapterNarration([cue], [{ samples: 3000, words: said }], 1000);
    const first = narration.cues[0]?.speechStartFrame ?? 0;
    expect(narration.cues[0]?.words.map((w) => [w.text, w.startFrame])).toEqual(
      cue.text.split(" ").map((w, i) => [w, first + i * 500]),
    );
  }
});

test("a title or a heading that is not a string or a say does not compile, and is a fault", () => {
  expect(() =>
    defineProject({
      // @ts-expect-error A show is not a title.
      title: show`a note``25%`,
      chapters: [],
    }),
  ).toThrow("defineProject: the title must be a string or a say");
  expect(() =>
    defineChapter({
      // @ts-expect-error A paragraph is not a heading.
      heading: paragraph(),
      metaphor: "a sheet",
      rows,
    }),
  ).toThrow("defineChapter: the heading must be a string or a say");
});

test("aula check: a bad pronounce of the title is an error at the line of its say", () => {
  const project = defineProject({
    // The say of the title is on the next line.
    title: say`The ${pronounce("lead pipes", { say: "led pipes" })} ${pronounce("GB", { phonemes: "ɡ/b" })} ${pronounce("x", { say: "" })}`,
    chapters: [],
  });
  const line = 178;
  expect(checkTitle(project, { host }).map((d) => [d.message, d.location?.file, d.location?.line])).toEqual(
    [
      'pronounce: the written part must be one word: "lead pipes"',
      `pronounce: the reading of "GB" has symbols that are not in Kokoro's token table: "/"`,
      'pronounce: the reading of "x" has no phonemes',
    ].map((message) => [message, "spoken-titles.test.ts", line]),
  );
  // A plain string has no problem.
  expect(checkTitle(defineProject({ title: "Pipes", chapters: [] }), { host })).toEqual([]);
});

test("aula check: a bad pronounce of a heading is an error at the line of its say", () => {
  const chapter = defineChapter({
    // The say of the heading is on the next line.
    heading: say`The ${pronounce("lead pipes", { say: "led pipes" })} ${pronounce("GB", { phonemes: "ɡ/b" })}`,
    metaphor: "a pipe",
    rows,
  });
  const line = 196;
  const project = defineProject({ title: "Pipes", theme, chapters: [chapter] });
  const read = readChapter(project, 1, { host });
  expect(read.diagnostics.map((d) => [d.message, d.location?.file, d.location?.line])).toEqual(
    [
      'pronounce: the written part must be one word: "lead pipes"',
      `pronounce: the reading of "GB" has symbols that are not in Kokoro's token table: "/"`,
    ].map((message) => [message, "spoken-titles.test.ts", line]),
  );
});
