// The text of a cue for a voice that reads text (#934): `plain`, the split into sentences, and
// `sentence-too-long` at the line of its say, with no voice loaded.
import path from "node:path";

import { expect, test } from "vitest";

import {
  checkTitle,
  AulaChapter,
  AulaVideo,
  m,
  paragraph,
  pronounce,
  readChapter,
  say,
  type SayTimelineItem,
  show,
  AulaThumbnail,
  videoRun,
} from "../src/index.ts";
import { narrationScript, stackFrames } from "aula-engine";
import { resolvedVideo, lazy } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

/** The line of the call to `here`, in this file. */
const here = (): number => stackFrames(tested, new Error("here"))[1]?.line ?? 0;

/** Diagnostics name this file by its base name. */
const host = {
  frames: (made: Error) => stackFrames(tested, made),
  name: (file: string) => path.basename(file),
  exists: () => true,
};

/** The most words of one sentence (`SENTENCE_WORDS` of the engine). */
const SENTENCE_WORDS = 22;

/** The project of one chapter. */
const project = async (chapter: AulaChapter, title: SayTimelineItem) =>
  await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "video",
      music: false,
      title,
      chapters: [lazy(chapter)],
    }),
  );

test("each cue has the text of each word for a text voice, and the first word of each sentence", async () => {
  await using _run = await videoRun(await pageEngine());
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
  const p = await project(chapter, say`Pipes`);
  const read = readChapter(p, 1, { host });
  expect(read.diagnostics).toEqual([]);
  if (read.value == null) throw new Error("the chapter did not read");
  const cue = narrationScript(tested, p, [read.value])[1]?.[1];
  expect(cue?.plain).toEqual([
    "It",
    "takes",
    "fifty",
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
  expect(narrationScript(tested, p, [read.value])[1]?.[0]?.plain).toEqual(["Units."]);
});

test("a sentence over the limit is an error at the line of its say; a sentence at the limit is not", async () => {
  await using _run = await videoRun(await pageEngine());
  // The says have 22 words (SENTENCE_WORDS), then "Short." and 23 words.
  const sayLine = here() + 1;
  const tooLong = say`Short. Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word.`;
  const chapter = AulaChapter({
    id: "long",
    heading: say`Long`,
    metaphor: "a pipe",
    camera: "off",
    timeline: () => [
      paragraph({}, {}),
      say`Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word.`,
      tooLong,
      show`a hold``25%`,
    ],
  });
  const read = readChapter(await project(chapter, say`Pipes`), 1, { host });
  expect(read.diagnostics.map((d) => [d.code, d.location?.file, d.location?.line])).toEqual([
    ["sentence-too-long", "sentences.test.ts", sayLine],
  ]);
  expect(read.diagnostics[0]?.message).toBe(
    `this sentence is too long to narrate: "Word Word Word Word Word Word Word Word…" has ${SENTENCE_WORDS + 1} spoken words; a sentence has at most ${SENTENCE_WORDS} spoken words`,
  );
});

test("a word of the lexicon counts as its spoken words, and the error names it", async () => {
  await using _run = await videoRun(await pageEngine());
  // 21 written words; the lexicon reads "CPM" as "C P M": 22 + 1 spoken words.
  const chapter = AulaChapter({
    id: "lexicon",
    heading: say`Lexicon`,
    metaphor: "a pipe",
    camera: "off",
    timeline: () => [
      paragraph({}, {}),
      say`Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word CPM.`,
      show`a hold``25%`,
    ],
  });
  const video = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "video",
      music: false,
      title: say`Pipes`,
      theme: { narration: { lexicon: { CPM: { say: "C P M" } } } },
      chapters: [lazy(chapter)],
    }),
  );
  const read = readChapter(video, 1, { host });
  expect(read.diagnostics.map((d) => d.message)).toEqual([
    `this sentence is too long to narrate: "Word Word Word Word Word Word Word Word…" has ${SENTENCE_WORDS + 1} spoken words ("CPM" is 3); a sentence has at most ${SENTENCE_WORDS} spoken words`,
  ]);
});

test("a number counts as its words", async () => {
  await using _run = await videoRun(await pageEngine());
  // 19 words, and "250,000" is four more: "two hundred fifty thousand".
  const chapter = AulaChapter({
    id: "numbers",
    heading: say`Numbers`,
    metaphor: "a pipe",
    camera: "off",
    timeline: () => [
      paragraph({}, {}),
      say`Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word 250,000.`,
      show`a hold``25%`,
    ],
  });
  const read = readChapter(await project(chapter, say`Pipes`), 1, { host });
  expect(read.diagnostics.map((d) => d.code)).toEqual(["sentence-too-long"]);
});

test("a title with a sentence over the limit is an error at the line of its say", async () => {
  await using _run = await videoRun(await pageEngine());
  // SENTENCE_WORDS + 1 words.
  const titleLine = here() + 1;
  const title = say`Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word Word.`;
  const long = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "video",
      music: false,
      title,
      chapters: [],
    }),
  );
  expect(checkTitle(long, { host }).map((d) => [d.code, d.location?.line])).toEqual([["sentence-too-long", titleLine]]);
});
