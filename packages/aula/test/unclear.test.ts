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

test("an unknown word: the G2P does not know it, and the note has its phonemes", async () => {
  await using _run = await videoRun(await pageEngine());
  // The word has no marks around it and no possessive, and each use is in the list.
  const read = lines("(Vrelkin) and “Vrelkin's” file. Vrelkin, then.", "en");
  expect(read.map((l) => l.split(":")[0])).toEqual(["unknown Vrelkin", "unknown Vrelkin", "unknown Vrelkin"]);
  for (const line of read) expect(line).toMatch(/: [^\s.,()"]+$/);
  // Common words, numbers, symbols and the words of aula's lexicon are known.
  expect(lines("The river is 50 ms wide at 9:30am, with x² ≤ 1, on GitHub.", "en")).toEqual([]);
});

test("an ambiguous word: the context decides its reading, and the lexicon gives it one", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(lines("The sin of x and cos x. Sin is here.", "en")).toEqual([
    "ambiguous sin: sine",
    "ambiguous cos: koz",
    "ambiguous Sin: sine",
  ]);
  expect(lines("In GB, (GB) is a code. a * 2", "en")).toEqual([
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
  say`${pronounce("Manim", { say: "man im" })} has ${pronounce("sin", { say: "sine" })} and 4 ${pronounce("GB", { phonemes: { aula: "ɡˈɪɡəbaɪts" } })}.`,
  show`a hold``25%`,
  say`Then sin is here.`,
];
const plain = () => [paragraph({}, {}), say`Vrelkin's GB and Lottie, with sin and (Vrelkin).`, show`a hold``25%`];
const short = () => [paragraph({}, {}), say`A square.`, show`a hold``25%`];

test("a word that pronounce decides is not in the list", async () => {
  await using _run = await videoRun(await pageEngine());
  // Only the use with no `pronounce`.
  expect((await ofTimeline(withPronounce, {}))?.map((u) => u.word)).toEqual(["sin"]);
});

test("a word that the video lexicon decides is not in the list", async () => {
  await using _run = await videoRun(await pageEngine());
  expect((await ofTimeline(plain, {}))?.map((u) => u.word)).toEqual(["Vrelkin", "GB", "sin", "Vrelkin"]);
  const lexicon: Lexicon = {
    Vrelkin: { say: "vrel kin" },
    GB: { say: "gigabytes" },
    sin: { say: "sine" },
  };
  expect(await ofTimeline(plain, lexicon)).toEqual([]);
});

/** The words of each cue of a project with unclear words in its title and its heading. */
const titleWords = async (lexicon: Lexicon) =>
  (await ofProject(short, lexicon, say`The lexicon of sin`, say`Lottie in GB`)).map((cue) => cue.map((u) => u.word));

test("the title and the headings: the video lexicon decides their words too", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await titleWords({})).toEqual([["sin"], ["GB"], []]);
  const lexicon: Lexicon = { sin: { say: "sine" }, GB: { say: "Great Britain" } };
  expect(await titleWords(lexicon)).toEqual([[], [], []]);
});

test("a Portuguese cue has the words that its G2P guesses, and no word of the English list", async () => {
  await using _run = await videoRun(await pageEngine());
  // `GB` and `3:00` are ambiguous in English only. "nginx" is a word of the training that the model is
  // not sure of.
  expect(lines("O Vrelkin de GB roda o nginx às 3:00.", "pt-br")).toEqual([
    "unknown Vrelkin: vɾˈɛwki",
    "unsure nginx: ˌẽʤĩˈɛks".normalize("NFD"),
  ]);
  expect(lines("O café e o pão estão na mesa.", "pt-br")).toEqual([]);
});

test("a Spanish cue has no unclear words of its own: a caller can give them", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(lines("En GB, sin, a las 3:00.", "es")).toEqual([]);
  expect(
    getEngine(tested).engine.unclearWordsFrom(
      "es",
      getEngine(tested).engine.words("El Docker aquí"),
      [{ word: "Docker", kind: "unknown", reading: "dˈɔkeɾ" }],
      ["el", "dˈɔkeɾ", "akˈi"],
    ),
  ).toEqual([{ word: "Docker", kind: "unknown", reading: "dˈɔkeɾ" }]);
  // English is unchanged after the Spanish cues.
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
