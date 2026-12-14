// The text of a cue for a voice that reads text (#934): `plain`, the split into sentences, and
// `sentence-too-long` at the line of its say, with no voice loaded.
import path from "node:path";

import { expect, test } from "vitest";

import {
  checkTitle,
  AulaChapter,
  AulaVideo,
  paragraph,
  pronounce,
  readChapter,
  say,
  type SayTimelineItem,
  show,
} from "../src/index.ts";
import { v8Frames } from "../src/run.ts";
import { narrationScript } from "../src/text.ts";
import { resolvedVideo } from "../src/test-inputs.ts";

/** Diagnostics name this file by its base name. */
const host = { frames: v8Frames, name: (file: string) => path.basename(file), exists: () => true };

/** The most words of one sentence (`CHUNK_WORDS` of the engine). */
const CHUNK_WORDS = 22;

/** The project of one chapter. */
const project = (chapter: AulaChapter, title: SayTimelineItem) =>
  resolvedVideo(AulaVideo({ id: "video", music: false, title, chapters: [chapter] }));

test("each cue has the text of each word for a text voice, and the first word of each sentence", () => {
  const chapter = AulaChapter({
    id: "units",
    heading: say`Units`,
    metaphor: "a pipe",
    camera: "off",
    timeline: () => [
      paragraph({}, {}),
      say`It takes 50 ms. Then the ${pronounce("GB", { say: "Gee Bee" })} drive and the ${pronounce("lead", { phonemes: { aula: "lˈɛd" } })} pipe end.`,
      show`a hold``25%`,
    ],
  });
  const p = project(chapter, say`Pipes`);
  const read = readChapter(p, 1, { host });
  expect(read.diagnostics).toEqual([]);
  if (read.value == null) throw new Error("the chapter did not read");
  const cue = narrationScript(p, [read.value])[1]?.[1];
  expect(cue?.plain).toEqual([
    "It",
    "takes",
    "50",
    "milliseconds.",
    "Then",
    "the",
    "Gee Bee",
    "drive",
    "and",
    "the",
    "lead",
    "pipe",
    "end.",
  ]);
  expect([...(cue?.sentences ?? [])]).toEqual([0, 4]);
  // The title and the heading get a period, as their spoken words do.
  expect(narrationScript(p, [read.value])[1]?.[0]?.plain).toEqual(["Units."]);
});

test("a sentence over the limit is an error at the line of its say; a sentence at the limit is not", () => {
  // The says have 22 words (CHUNK_WORDS), then "Short." and 23 words.
  const sayLine = 80;
  const chapter = AulaChapter({
    id: "long",
    heading: say`Long`,
    metaphor: "a pipe",
    camera: "off",
    timeline: () => [
      paragraph({}, {}),
      say`Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word.`,
      say`Short. Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word.`,
      show`a hold``25%`,
    ],
  });
  const read = readChapter(project(chapter, say`Pipes`), 1, { host });
  expect(read.diagnostics.map((d) => [d.code, d.location?.file, d.location?.line])).toEqual([
    ["sentence-too-long", "sentences.test.ts", sayLine],
  ]);
  expect(read.diagnostics[0]?.message).toBe(
    `this sentence is too long to narrate: "Word Word Word Word Word Word Word Word…" has ${CHUNK_WORDS + 1} words; a sentence has at most ${CHUNK_WORDS} words`,
  );
});

test("a number counts as its words", () => {
  // "250,000" is five words: "two hundred and fifty thousand".
  const chapter = AulaChapter({
    id: "numbers",
    heading: say`Numbers`,
    metaphor: "a pipe",
    camera: "off",
    timeline: () => [
      paragraph({}, {}),
      say`Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word 250,000.`,
      show`a hold``25%`,
    ],
  });
  const read = readChapter(project(chapter, say`Pipes`), 1, { host });
  expect(read.diagnostics.map((d) => d.code)).toEqual(["sentence-too-long"]);
});

test("a title with a sentence over the limit is an error at the line of its say", () => {
  // CHUNK_WORDS + 1 words.
  const title = say`Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word.`;
  const titleLine = 112;
  const long = resolvedVideo(AulaVideo({ id: "video", music: false, title, chapters: [] }));
  expect(checkTitle(long, { host }).map((d) => [d.code, d.location?.line])).toEqual([["sentence-too-long", titleLine]]);
});
