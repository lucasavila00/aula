// The words whose reading is not clear (#495): `aula check` gives a note for each one.
import path from "node:path";

import { expect, test } from "vitest";

import {
  AulaChapter,
  AulaThumbnail,
  AulaVideo,
  m,
  paragraph,
  pronounce,
  readChapter,
  say,
  show,
  videoRun,
} from "../src/index.ts";
import type { Lexicon, NarrationLanguage } from "aula-engine";
import type { SayTimelineItem, TimelineItem } from "../src/engine.ts";
import { getEngine, narrationScript, phonemize, stackFrames, unclearWords } from "aula-engine";
import { type ThemePart } from "../src/index.ts";
import { resolvedVideo, lazy } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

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

const host = {
  frames: (made: Error) => stackFrames(tested, made),
  name: (file: string) => path.basename(file),
  exists: () => true,
};

/** The unclear words of each cue of a one-chapter project with these timeline: the title, the
 * heading and the first paragraph. */
const ofProject = async (
  timeline: () => TimelineItem[],
  lexicon: Lexicon,
  title: SayTimelineItem,
  heading: SayTimelineItem,
) => {
  const chapter = AulaChapter({ id: "words", heading, metaphor: "a sheet", camera: "off", timeline });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "video",
      music: false,
      title,
      theme: m.mergeTheme(theme, { narration: { lexicon } }),
      chapters: [lazy(chapter)],
    }),
  );
  const read = readChapter(project, 1, { host });
  expect(read.diagnostics).toEqual([]);
  const script = narrationScript(tested, project, read.value == null ? [] : [read.value]);
  return script.flat().map((cue) => unclearWords(tested, project.language, cue.words));
};

/** The unclear words of the first paragraph of a one-chapter project with these timeline. */
const ofTimeline = async (timeline: () => TimelineItem[], lexicon: Lexicon) =>
  (await ofProject(timeline, lexicon, say`Words`, say`Words`))[2];

/** Each unclear word of a text as `kind word: reading`. */
const lines = (text: string, language: NarrationLanguage) =>
  getEngine(tested)
    .engine.unclearWords(language, getEngine(tested).engine.words(text))
    .map((u) => `${u.kind} ${u.word}: ${u.reading}`);

test("an unknown word: no dictionary has it, so eSpeak NG reads it", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(lines("The playhead moves, and Lottie keeps the Kolmogorov file.", "en")).toEqual([
    `unknown playhead: ${phonemize(tested, "playhead", {})}`,
    `unknown Lottie: ${phonemize(tested, "Lottie", {})}`,
    `unknown Kolmogorov: ${phonemize(tested, "Kolmogorov", {})}`,
  ]);
  // The word has no marks around it and no possessive, and each use is in the list.
  expect(lines("(Manim) and “Manim's” file. Manim, then.", "en").map((l) => l.split(":")[0])).toEqual([
    "unknown Manim",
    "unknown Manim",
    "unknown Manim",
  ]);
  // The reading is the reading of the whole word, as the video lexicon takes it.
  expect(lines("Use Node.js here.", "en")).toEqual([`unknown Node.js: ${phonemize(tested, "Node.js", {})}`]);
  // A code name is unknown only when a part of it is not a word.
  expect(lines("Call addUpdater with rateFunc.", "en").map((l) => l.split(":")[0])).toEqual(["unknown rateFunc"]);
});

test("a word that a dictionary has is not in the list", async () => {
  await using _run = await videoRun(await pageEngine());
  // misaki's dictionaries, aula's lexicon and its rules, and the symbols that eSpeak NG reads.
  for (const text of [
    "I read the lead, and the lead singer read it.",
    "The WASM file and the JSON's keys, with json-yaml in package.json.",
    "It is 50 ms and 8GB, at 9:30am, with x² ≤ 1 → f(x) = 3/4.",
    "The API uses HTTP in JavaScript, on GitHub.",
    "Version v1.2.3 of tan x.",
    // The lexicon has config, and the past tense of a dictionary word has its stem's reading.
    "The config caps it, so it capped, dropped and carried the configs.",
  ]) {
    expect({ text, words: lines(text, "en") }).toEqual({ text, words: [] });
  }
});

test("an ambiguous word: the context decides its reading, and the lexicon gives it one", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(lines("The sin of x and cos x. Sin is here.", "en")).toEqual([
    "ambiguous sin: sine",
    "ambiguous cos: koz",
    "ambiguous Sin: sine",
  ]);
  expect(lines("In GB, (GB) is a code. a * b", "en")).toEqual([
    "ambiguous GB: gigabytes",
    "ambiguous GB: gigabytes",
    "ambiguous *: times",
  ]);
  expect(lines("At 3:00 we meet, or at 14:30.", "en")).toEqual([
    "ambiguous 3:00: three o'clock",
    "ambiguous 14:30: fourteen thirty",
  ]);
  // A unit after a number and a time with "am" or "pm" have one reading.
  expect(lines("It is 4 GB or 8GB, at 9:30am and 3:00pm. The MB and 2 * 3.", "en")).toEqual(["ambiguous *: times"]);
});

const withPronounce = () => [
  paragraph({}, {}),
  say`${pronounce("Manim", { say: "man im" })} has ${pronounce("sin", { say: "sine" })} and 4 ${pronounce("GB", { phonemes: { aula: "ɡˈɪɡəbIts" } })}.`,
  show`a hold``25%`,
  say`Then Manim is here.`,
];
const plain = () => [paragraph({}, {}), say`Manim's GB and Lottie, with sin and (Manim).`, show`a hold``25%`];
const short = () => [paragraph({}, {}), say`A square.`, show`a hold``25%`];

test("a word that pronounce decides is not in the list", async () => {
  await using _run = await videoRun(await pageEngine());
  // Only the use with no `pronounce`.
  expect(await ofTimeline(withPronounce, {})).toEqual([
    { word: "Manim", kind: "unknown", reading: phonemize(tested, "Manim", {}) },
  ]);
});

test("a word that the video lexicon decides is not in the list", async () => {
  await using _run = await videoRun(await pageEngine());
  expect((await ofTimeline(plain, {}))?.map((u) => u.word)).toEqual(["Manim", "GB", "Lottie", "sin", "Manim"]);
  const lexicon: Lexicon = {
    Manim: { say: "man im" },
    // An entry with the reading that the word has now says that the reading is correct.
    Lottie: { phonemes: { aula: phonemize(tested, "Lottie", {}) } },
    GB: { say: "gigabytes" },
    sin: { say: "sine" },
  };
  expect(await ofTimeline(plain, lexicon)).toEqual([]);
});

/** The words of each cue of a project with unclear words in its title and its heading. */
const titleWords = async (lexicon: Lexicon) =>
  (await ofProject(short, lexicon, say`The lexicon of Manim`, say`Lottie in GB`)).map((cue) => cue.map((u) => u.word));

test("the title and the headings: the video lexicon decides their words too", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await titleWords({})).toEqual([["Manim"], ["Lottie", "GB"], []]);
  const lexicon: Lexicon = { Manim: { say: "man im" }, Lottie: { say: "lotty" }, GB: { say: "Great Britain" } };
  expect(await titleWords(lexicon)).toEqual([[], [], []]);
});

test("a localized cue takes the same path, with its own data (#1462)", async () => {
  await using _run = await videoRun(await pageEngine());
  // pt-BR and es have no ambiguous list (the list is English) and no dictionary in their
  // pipe for a word to miss: eSpeak NG reads each word by its rules. So the English list does
  // not read their words — no `GB`/`sin`/`3:00` notes — and `unclearWords` finds none.
  for (const language of ["pt-br", "es"] as const) {
    expect(lines("Em GB, sin, às 3:00.", language)).toEqual([]);
    // A caller that supplies the parts and the alone-phonemes of its language gets the
    // unknown notes of that language, as English does.
    expect(
      getEngine(tested).engine.unclearWordsFrom(
        language,
        getEngine(tested).engine.words("O Docker aqui"),
        ["Docker"],
        ["u", "dˈɔkeɾ", "akˈi"],
      ),
    ).toEqual([{ word: "Docker", kind: "unknown", reading: "dˈɔkeɾ" }]);
  }
  // English is unchanged after the localized cues.
  expect(lines("The sin of GB at 3:00.", "en")).toEqual([
    "ambiguous sin: sine",
    "ambiguous GB: gigabytes",
    "ambiguous 3:00: three o'clock",
  ]);
});

test("the phonemes do not change", async () => {
  await using _run = await videoRun(await pageEngine());
  const text = "Manim draws the sin of x in GB at 3:00, and Lottie keeps it.";
  const before = phonemize(tested, text, {});
  getEngine(tested).engine.unclearWords("en", getEngine(tested).engine.words(text));
  expect(phonemize(tested, text, {})).toBe(before);
});
