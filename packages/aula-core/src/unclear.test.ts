// The words whose reading is not clear (#495): `aula check` gives a note for each one.
import path from "node:path";

import { expect, test } from "vitest";

import { defineChapter, defineProject, paragraph, pronounce, readChapter, say, show } from "./index.ts";
import type { Lexicon, Row } from "./index.ts";
import { v8Frames } from "./run.ts";
import { narrationScript, phonemize, unclearWords, words, type Theme } from "./text.ts";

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

const host = { frames: v8Frames, name: (file: string) => path.basename(file), exists: () => true };

/** The unclear words of each cue of a one-chapter project with these rows: the title, the
 * heading and the first paragraph. */
const ofProject = (rows: () => Row[], lexicon: Lexicon, title = "Words", heading = "Words") => {
  const chapter = defineChapter({ id: "words", heading, metaphor: "a sheet", camera: "off", rows });
  const project = defineProject({ id: "video", music: false, title, theme, lexicon, chapters: [chapter] });
  const read = readChapter(project, 1, { host });
  expect(read.diagnostics).toEqual([]);
  const script = narrationScript(project, read.value === undefined ? [] : [read.value]);
  return script.flat().map((cue) => unclearWords(cue.words));
};

/** The unclear words of the first paragraph of a one-chapter project with these rows. */
const ofRows = (rows: () => Row[], lexicon: Lexicon = {}) => ofProject(rows, lexicon)[2];

/** Each unclear word of a text as `kind word: reading`. */
const lines = (text: string) => unclearWords(words(text)).map((u) => `${u.kind} ${u.word}: ${u.reading}`);

test("an unknown word: no dictionary has it, so eSpeak NG reads it", () => {
  expect(lines("The playhead moves, and Lottie keeps the Kolmogorov file.")).toEqual([
    `unknown playhead: ${phonemize("playhead")}`,
    `unknown Lottie: ${phonemize("Lottie")}`,
    `unknown Kolmogorov: ${phonemize("Kolmogorov")}`,
  ]);
  // The word has no marks around it and no possessive, and each use is in the list.
  expect(lines("(Manim) and “Manim's” file. Manim, then.").map((l) => l.split(":")[0])).toEqual([
    "unknown Manim",
    "unknown Manim",
    "unknown Manim",
  ]);
  // The reading is the reading of the whole word, as the project lexicon takes it.
  expect(lines("Use Node.js here.")).toEqual([`unknown Node.js: ${phonemize("Node.js")}`]);
  // A code name is unknown only when a part of it is not a word.
  expect(lines("Call addUpdater with rateFunc.").map((l) => l.split(":")[0])).toEqual(["unknown rateFunc"]);
});

test("a word that a dictionary has is not in the list", () => {
  // misaki's dictionaries, aula's lexicon and its rules, and the symbols that eSpeak NG reads.
  for (const text of [
    "I read the lead, and the lead singer read it.",
    "The ONNX file and the JSON's keys, with wasm-bindgen in package.json.",
    "It is 50 ms and 8GB, at 9:30am, with x² ≤ 1 → f(x) = 3/4.",
    "The API uses HTTP in JavaScript, on GitHub.",
    "Version v1.2.3 of tan x.",
    // The lexicon has config, and the past tense of a dictionary word has its stem's reading.
    "The config caps it, so it capped, dropped and carried the configs.",
  ]) {
    expect({ text, words: lines(text) }).toEqual({ text, words: [] });
  }
});

test("an ambiguous word: the context decides its reading, and the lexicon gives it one", () => {
  expect(lines("The sin of x and cos x. Sin is here.")).toEqual([
    "ambiguous sin: sine",
    "ambiguous cos: koz",
    "ambiguous Sin: sine",
  ]);
  expect(lines("In GB, (GB) is a code. a * b")).toEqual([
    "ambiguous GB: gigabytes",
    "ambiguous GB: gigabytes",
    "ambiguous *: times",
  ]);
  expect(lines("At 3:00 we meet, or at 14:30.")).toEqual(["ambiguous 3:00: 3 o'clock", "ambiguous 14:30: 14 30"]);
  // A unit after a number and a time with "am" or "pm" have one reading.
  expect(lines("It is 4 GB or 8GB, at 9:30am and 3:00pm. The MB and 2 * 3.")).toEqual(["ambiguous *: times"]);
});

const withPronounce = () => [
  paragraph(),
  say`${pronounce("Manim", { aula: { say: "man im" }, phonon: { say: "man im" } })} has ${pronounce("sin", { aula: { say: "sine" }, phonon: { say: "sine" } })} and 4 ${pronounce("GB", { aula: { phonemes: "ɡˈɪɡəbIts" } })}.`,
  show`a hold``25%`,
  say`Then Manim is here.`,
];
const plain = () => [paragraph(), say`Manim's GB and Lottie, with sin and (Manim).`, show`a hold``25%`];
const short = () => [paragraph(), say`A square.`, show`a hold``25%`];

test("a word that pronounce decides is not in the list", () => {
  // Only the use with no `pronounce`.
  expect(ofRows(withPronounce)).toEqual([{ word: "Manim", kind: "unknown", reading: phonemize("Manim") }]);
});

test("a word that the project lexicon decides is not in the list", () => {
  expect(ofRows(plain)?.map((u) => u.word)).toEqual(["Manim", "GB", "Lottie", "sin", "Manim"]);
  const lexicon: Lexicon = {
    aula: {
      Manim: { say: "man im" },
      // An entry with the reading that the word has now says that the reading is correct.
      Lottie: { phonemes: phonemize("Lottie") },
      GB: { say: "gigabytes" },
      sin: { say: "sine" },
    },
  };
  expect(ofRows(plain, lexicon)).toEqual([]);
});

/** The words of each cue of a project with unclear words in its title and its heading. */
const titleWords = (lexicon: Lexicon) =>
  ofProject(short, lexicon, "The lexicon of Manim", "Lottie in GB").map((cue) => cue.map((u) => u.word));

test("the title and the headings: the project lexicon decides their words too", () => {
  expect(titleWords({})).toEqual([["Manim"], ["Lottie", "GB"], []]);
  const lexicon: Lexicon = {
    aula: { Manim: { say: "man im" }, Lottie: { say: "lotty" }, GB: { say: "Great Britain" } },
  };
  expect(titleWords(lexicon)).toEqual([[], [], []]);
});

test("the phonemes do not change", () => {
  const text = "Manim draws the sin of x in GB at 3:00, and Lottie keeps it.";
  const before = phonemize(text);
  unclearWords(words(text));
  expect(phonemize(text)).toBe(before);
});
