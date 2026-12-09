// The project lexicon (#483): `defineProject({ lexicon })` gives each word one reading in all of
// the video. A word of it is spoken as a `pronounce` word that aula writes at each use.
import path from "node:path";

import { expect, test } from "vitest";

import { checkLexicon, defineChapter, defineProject, paragraph, pronounce, readChapter, say, show } from "./index.ts";
import type { Lexicon, Row } from "./index.ts";
import { v8Frames } from "./run.ts";
import { chapterNarration, narrationScript, phonemize, type Theme } from "./text.ts";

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

const LEXICON: Lexicon = {
  aula: {
    aula: { phonemes: "ˈWlə" },
    Mobject: { say: "M object" },
    GB: { say: "Great Britain" },
  },
};

/** The cue of the first paragraph of a one-chapter project with these rows and this lexicon. */
const cue = (rows: () => Row[], lexicon: Lexicon = LEXICON) => {
  const chapter = defineChapter({ id: "words", heading: "Words", metaphor: "a sheet", camera: "off", rows });
  const project = defineProject({ id: "words", music: false, title: "Words", theme, lexicon, chapters: [chapter] });
  const read = readChapter(project, 1, { host });
  expect(read.diagnostics).toEqual([]);
  const text = read.value;
  if (text === undefined) throw new Error("the chapter did not read");
  const found = narrationScript(project, [text])[1]?.[1];
  if (found === undefined) throw new Error("no cue");
  return found;
};

/** The spoken text of one say: its words, as the narrator joins them. */
const spoken = (rows: () => Row[], lexicon?: Lexicon) => cue(rows, lexicon).words.join(" ");

const one = (text: TemplateStringsArray) => () => [paragraph(), say(text), show`a hold``25%`];

test("a word of the lexicon is spoken in misaki's inline form, and the screen shows the written word", () => {
  const c = cue(one`In aula, a Mobject is a thing.`);
  expect(c.text).toBe("In aula, a Mobject is a thing.");
  expect(c.words.join(" ")).toBe(`In [aula](/ˈWlə/), a [Mobject](/${phonemize("M object")}/) is a thing.`);
});

test("a word of the lexicon keeps its word time, and its time covers all of the reading", () => {
  const c = cue(one`So (aula's) Mobject is here.`);
  // The narrator's words: one for each written word, also with spaces in the phonemes.
  expect(c.words).toEqual(["So", "([aula's](/ˈWləz/))", `[Mobject](/${phonemize("M object")}/)`, "is", "here."]);
  const starts = Float64Array.from(c.words, (_, i) => i * 0.5);
  const narration = chapterNarration([c], [{ samples: 3000, starts }], 1000);
  expect(narration.cues[0]?.words.map((w) => [w.text, w.startFrame])).toEqual([
    ["So", 0],
    ["(aula's)", 500],
    ["Mobject", 1000],
    ["is", 1500],
    ["here.", 2000],
  ]);
});

test("a project entry replaces an entry of aula's lexicon", () => {
  // aula's lexicon reads GB as "gigabytes".
  expect(phonemize("GB")).toBe(phonemize("gigabytes"));
  expect(spoken(one`It is GB.`)).toBe(`It is [GB](/${phonemize("Great Britain")}/).`);
  expect(phonemize("It is GB.", LEXICON)).toBe(phonemize("It is Great Britain."));
});

/** A say with a pronounce of a word of the lexicon, and the same word with no pronounce. */
const both = () => [
  paragraph(),
  say`The file is 4 ${pronounce("GB", { aula: { say: "gigabytes" }, phonon: { say: "gigabytes" } })}, in GB.`,
  show`a hold``25%`,
];

test("pronounce in the say replaces a project entry", () => {
  expect(spoken(both)).toBe(
    `The file is 4 [GB](/${phonemize("gigabytes")}/), in [GB](/${phonemize("Great Britain")}/).`,
  );
});

test("the case is the same; a lowercase key also matches a capital first letter", () => {
  expect(spoken(one`Aula and aula.`)).toBe("[Aula](/ˈWlə/) and [aula](/ˈWlə/).");
  expect(spoken(one`AULA, mobject, MOBJECT, gb and Gb.`)).toBe("AULA, mobject, MOBJECT, gb and Gb.");
  // Only the whole word.
  expect(spoken(one`aulas, Mobjects and GBs.`)).toBe("aulas, Mobjects and GBs.");
});

test("phonemize takes the lexicon, so a reading can be tested before the narration", () => {
  expect(phonemize("I like aula.", { aula: { aula: { phonemes: "ˈWlə" } } })).toBe(phonemize("I like owla."));
  expect(phonemize("I like aula.")).not.toBe(phonemize("I like owla."));
});

/** The file and the line of a diagnostic. */
const at = (d: { location?: { file: string; line: number } | undefined }) => [d.location?.file, d.location?.line];

test("aula check: a key that is not one word, an empty say and a phoneme not in the token table are errors at defineProject", () => {
  // The defineProject call is on the next line.
  const project = defineProject({
    id: "words",
    music: false,
    title: "Words",
    chapters: [],
    lexicon: {
      aula: {
        "two words": { say: "two" },
        "(aula)": { phonemes: "ˈWlə" },
        GB: { say: " " },
        Mobject: { phonemes: "ɛm/" },
        aula: { phonemes: "ˈWlə" },
      },
      phonon: { Felix: { say: "" } },
    },
  });
  const line = 110;
  // Readings from JavaScript with no types.
  const tables = project.lexicon;
  Reflect.set(tables.aula ?? {}, "bad", { words: "x" });
  Reflect.set(tables.phonon ?? {}, "Lottie", { phonemes: "lˈɒti" });
  expect(checkLexicon(project, { host }).map((d) => [d.severity, d.message, ...at(d)])).toEqual(
    [
      'lexicon.aula: the reading of "bad" is not { say: string } or { phonemes: string }',
      'lexicon.phonon: the reading of "Lottie" is not { say: string }',
      'lexicon: the key "two words" is not one word',
      'lexicon: the key "(aula)" is not one word',
      'lexicon.aula: the reading of "GB" is empty',
      `lexicon.aula: the reading of "Mobject" has symbols that are not in Kokoro's token table: "/"`,
      'lexicon.phonon: the reading of "Felix" is empty',
    ].map((message) => ["error", message, "lexicon.test.ts", line]),
  );
  // An entry with a problem is left out; the others apply.
  const lexicon = project.lexicon;
  expect(phonemize("aula Mobject GB", lexicon)).toBe(phonemize("owla Mobject GB"));
  expect(
    checkLexicon(defineProject({ id: "words", music: false, title: "Words", chapters: [], lexicon: LEXICON })),
  ).toEqual([]);
});

test("the title and a heading are spoken with the lexicon, and the screen shows them as written (#491)", () => {
  const rows = one`In aula, a Mobject is a thing.`;
  const chapter = defineChapter({
    id: "what-aula-s-mobject-draws",
    heading: "What aula's Mobject draws",
    metaphor: "a sheet",
    camera: "off",
    rows,
  });
  const project = defineProject({
    id: "aula-and-gb",
    music: false,
    title: "Aula and GB",
    theme,
    lexicon: LEXICON,
    chapters: [chapter],
  });
  const read = readChapter(project, 1, { host });
  expect(read.diagnostics).toEqual([]);
  const text = read.value;
  if (text === undefined) throw new Error("the chapter did not read");
  // The chapter card draws the heading of the chapter's text: it has no reading in it.
  expect(text.heading).toBe("What aula's Mobject draws");
  const script = narrationScript(project, [text]);
  const [title, heading, first] = [script[0]?.[0], script[1]?.[0], script[1]?.[1]];
  if (title === undefined || heading === undefined || first === undefined) throw new Error("no cue");
  expect(title.text).toBe("Aula and GB.");
  expect(title.words.join(" ")).toBe(`[Aula](/ˈWlə/) and [GB](/${phonemize("Great Britain")}/).`);
  expect(heading.text).toBe("What aula's Mobject draws.");
  expect(heading.words).toEqual(["What", "[aula's](/ˈWləz/)", `[Mobject](/${phonemize("M object")}/)`, "draws."]);
  // The heading has the phonemes of the same words in a say.
  expect(phonemize(heading.words.join(" "))).toBe(phonemize("What aula's Mobject draws.", LEXICON));
  expect(first.words).toContain("[aula](/ˈWlə/),");
  // The word times of the heading are on its written words, from the start of the chapter.
  const starts = Float64Array.from(heading.words, (_, i) => i * 0.5);
  const narration = chapterNarration([heading], [{ samples: 2000, starts }], 1000);
  expect(narration.cues[0]?.text).toBe("What aula's Mobject draws.");
  expect(narration.cues[0]?.words.map((w) => [w.text, w.startFrame])).toEqual([
    ["What", 0],
    ["aula's", 500],
    ["Mobject", 1000],
    ["draws.", 1500],
  ]);
  // With no lexicon, the title is spoken as it is written. The heading has its readings in the
  // chapter text, as each say has (#499).
  const plain = narrationScript(
    { title: project.title, pauseBetweenParagraphsSeconds: 2, pauseBetweenSentencesSeconds: 1 },
    [text],
  );
  expect(plain[0]?.[0]?.words).toEqual(["Aula", "and", "GB."]);
  expect(plain[1]?.[0]?.words).toEqual(heading.words);
});

test("the old flat lexicon is an error at defineProject", () => {
  // A lexicon from JavaScript with no types, in the shape before #1071.
  const flat: unknown = { Felix: { say: "fee-lix" } };
  const project = defineProject({ id: "words", music: false, title: "Words", chapters: [] });
  Reflect.set(project, "lexicon", flat);
  expect(checkLexicon(project, { host }).map((d) => d.message)).toEqual([
    'lexicon: "Felix" is not a provider of voices (aula or phonon)',
  ]);
});

test("pronounce takes a reading for each provider, and phonemes only for aula", () => {
  const readings: unknown = { phonon: { phonemes: "fˈilɪks" } };
  expect(() => Reflect.apply(pronounce, undefined, ["Felix", readings])).toThrow(
    "pronounce: give the phonon reading as { say: string }: the voices of Phonon read text",
  );
  expect(() => Reflect.apply(pronounce, undefined, ["GB", { say: "gigabytes" }])).toThrow(
    'pronounce: "say" is not a provider of voices (aula or phonon)',
  );
  expect(() => pronounce("GB", {})).toThrow("pronounce: give a reading for one provider or more: aula, phonon");
});

test("each voice gets the reading of its provider: aula in the words, phonon in the plain text (#1071)", () => {
  const lexicon: Lexicon = {
    aula: { Felix: { phonemes: "fˈilɪks" }, GB: { say: "Great Britain" } },
    phonon: { Felix: { say: "fee-lix" }, Lottie: { say: "lotty" } },
  };
  const c = cue(
    () => [
      paragraph(),
      say`Felix's GB, Lottie and ${pronounce("lead", { aula: { phonemes: "lˈɛd" } })} ${pronounce("read", { phonon: { say: "red" } })}.`,
      show`a hold``25%`,
    ],
    lexicon,
  );
  // aula: its readings in misaki's inline form; a word with no aula reading stays as written.
  expect(c.words).toEqual([
    "[Felix's](/fˈilɪksɪz/)",
    `[GB](/${phonemize("Great Britain")}/),`,
    "Lottie",
    "and",
    "[lead](/lˈɛd/)",
    "read.",
  ]);
  // phonon: its readings in words; a word with no phonon reading is the written word.
  // aula's lexicon rules apply to the plain text too: "GB" alone is "gigabytes".
  expect(c.plain).toEqual(["fee-lix's", "gigabytes,", "lotty", "and", "lead", "red."]);
  expect(c.readers).toEqual([
    { aula: true, phonon: true },
    { aula: true, phonon: false },
    { aula: false, phonon: true },
    { aula: false, phonon: false },
    { aula: true, phonon: false },
    { aula: false, phonon: true },
  ]);
  // The phonon table does not change the phonemes of the aula voices.
  expect(phonemize("Lottie and Felix", lexicon)).toBe(phonemize("Lottie and [Felix](/fˈilɪks/)"));
});
