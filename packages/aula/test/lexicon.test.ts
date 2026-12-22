// The lexicon of the theme (#483, #1157): `AulaVideo({ theme: { narration: { lexicon } } })` gives each word one reading in all of
// the video. A word of it is spoken as a `pronounce` word that aula writes at each use.
import path from "node:path";

import { expect, test } from "vitest";

import {
  checkLexicon,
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
import type { Lexicon } from "aula-engine";
import type { TimelineItem } from "../src/engine.ts";
import { chapterNarration, getLexiconMemoized, narrationScript, phonemize, stackFrames } from "aula-engine";
import { theme as defaultTheme } from "../src/theme.ts";
import { type ThemePart } from "../src/index.ts";
import { resolvedVideo, lazy } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

/** The line of the call to `here`, in this file. */
const here = (): number => stackFrames(tested, new Error("here"))[1]?.line ?? 0;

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

/** Diagnostics name this file by its base name. */
const host = {
  frames: (made: Error) => stackFrames(tested, made),
  name: (file: string) => path.basename(file),
  exists: () => true,
};

const LEXICON: Lexicon = {
  aula: { phonemes: { aula: "ˈaʊlə" } },
  Mobject: { say: "M object" },
  GB: { say: "Great Britain" },
};

/** The cue of the first paragraph of a one-chapter project with these timeline and this lexicon. */
const cue = async (timeline: () => TimelineItem[], lexicon: Lexicon) => {
  const chapter = AulaChapter({ id: "words", heading: say`Words`, metaphor: "a sheet", camera: "off", timeline });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "words",
      music: false,
      title: say`Words`,
      theme: m.mergeTheme(theme, { narration: { lexicon } }),
      chapters: [lazy(chapter)],
    }),
  );
  const read = readChapter(project, 1, { host });
  expect(read.diagnostics).toEqual([]);
  const text = read.value;
  if (text == null) throw new Error("the chapter did not read");
  const found = narrationScript(tested, project, [text])[1]?.[1];
  if (found == null) throw new Error("no cue");
  return found;
};

/** The spoken text of one say: its words, as the narrator joins them. */
const spoken = async (timeline: () => TimelineItem[], lexicon?: Lexicon | null | undefined) =>
  (await cue(timeline, lexicon ?? LEXICON)).words.join(" ");

const one = (text: TemplateStringsArray) => () => [paragraph({}, {}), say(text), show`a hold``25%`];

test("a word of the lexicon is spoken in the inline form, and the screen shows the written word", async () => {
  await using _run = await videoRun(await pageEngine());
  const c = await cue(one`In aula, a Mobject is a thing.`, LEXICON);
  expect(c.text).toBe("In aula, a Mobject is a thing.");
  expect(c.words.join(" ")).toBe(`In [aula](/ˈaʊlə/), a [Mobject](/${phonemize(tested, "M object", {})}/) is a thing.`);
});

test("a word of the lexicon keeps its word time, and its time covers all of the reading", async () => {
  await using _run = await videoRun(await pageEngine());
  const c = await cue(one`So (aula's) Mobject is here.`, LEXICON);
  // The narrator's words: one for each written word, also with spaces in the phonemes.
  expect(c.words).toEqual([
    "So",
    "([aula's](/ˈaʊləz/))",
    `[Mobject](/${phonemize(tested, "M object", {})}/)`,
    "is",
    "here.",
  ]);
  const words = Uint32Array.from(c.words, (_, i) => i * 500);
  const narration = chapterNarration(tested, [c], [{ samples: 3000, words }], 1000);
  expect(narration.cues[0]?.words.map((w) => [w.text, w.startFrame])).toEqual([
    ["So", 0],
    ["(aula's)", 500],
    ["Mobject", 1000],
    ["is", 1500],
    ["here.", 2000],
  ]);
});

test("a project entry replaces an entry of aula's lexicon", async () => {
  await using _run = await videoRun(await pageEngine());
  // aula's lexicon reads GB as "gigabytes".
  expect(phonemize(tested, "GB", {})).toBe(phonemize(tested, "gigabytes", {}));
  expect(await spoken(one`It is GB.`)).toBe(`It is [GB](/${phonemize(tested, "Great Britain", {})}/).`);
  expect(phonemize(tested, "It is GB.", LEXICON)).toBe(phonemize(tested, "It is Great Britain.", {}));
});

/** A say with a pronounce of a word of the lexicon, and the same word with no pronounce. */
const both = () => [
  paragraph({}, {}),
  say`The file is 4 ${pronounce("GB", { say: "gigabytes" })}, in GB.`,
  show`a hold``25%`,
];

test("pronounce in the say replaces a project entry", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await spoken(both)).toBe(
    `The file is 4 [GB](/${phonemize(tested, "gigabytes", {})}/), in [GB](/${phonemize(tested, "Great Britain", {})}/).`,
  );
});

test("the case is the same; a lowercase key also matches a capital first letter", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await spoken(one`Aula and aula.`)).toBe("[Aula](/ˈaʊlə/) and [aula](/ˈaʊlə/).");
  expect(await spoken(one`AULA, mobject, MOBJECT, gb and Gb.`)).toBe("AULA, mobject, MOBJECT, gb and Gb.");
  // Only the whole word.
  expect(await spoken(one`aulas, Mobjects and GBs.`)).toBe("aulas, Mobjects and GBs.");
});

test("phonemize takes the lexicon, so a reading can be tested before the narration", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(phonemize(tested, "I like aula.", { aula: { phonemes: { aula: "ˈaʊlə" } } })).toBe(
    phonemize(tested, "I like owla.", {}),
  );
  expect(phonemize(tested, "I like aula.", {})).not.toBe(phonemize(tested, "I like owla.", {}));
});

/** The file and the line of a diagnostic. */
const at = (d: { location?: { file: string; line: number } | undefined | null }) => [
  d.location?.file,
  d.location?.line,
];

test("aula check: a key that is not one word, an empty say and a phoneme not in the token table are errors at AulaVideo", async () => {
  await using _run = await videoRun(await pageEngine());
  const line = here() + 1;
  const defined = AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id: "words",
    music: false,
    title: say`Words`,
    chapters: [],
    theme: {
      narration: {
        lexicon: {
          "two words": { say: "two" },
          "(aula)": { phonemes: { aula: "ˈaʊlə" } },
          GB: { say: " " },
          Mobject: { say: "M object", phonemes: { aula: "ɛm/" } },
          aula: { phonemes: { aula: "ˈaʊlə" } },
          Felix: { say: "", phonemes: { aula: "fˈilɪks" } },
        },
      },
    },
  });
  const project = await resolvedVideo(defined);
  // Readings from JavaScript with no types.
  for (const [word, reading] of [
    ["bad", { words: "x" }],
    ["Lottie", { phonemes: { phonon: "lˈɒti" } }],
    ["Kolmogorov", { phonemes: { espeak: "kˈɒlməɡˌɒɹəf" } }],
    ["Manim", {}],
    ["Vite", { phonemes: {} }],
    ["sin", { say: 1 }],
    ["cos", { phonemes: { aula: 1 } }],
    ["tan", "tan"],
  ] as const) {
    Reflect.set(project.theme.narration.lexicon, word, reading);
  }
  expect(checkLexicon(project, { host }).map((d) => [d.severity, d.message, ...at(d)])).toEqual(
    [
      'lexicon: the reading of "bad": "words" is not a key of a reading (say or phonemes)',
      'lexicon: the reading of "Lottie": "phonon" is not a provider of voices that reads phonemes (aula)',
      'lexicon: the reading of "Kolmogorov": "espeak" is not a provider of voices that reads phonemes (aula)',
      'lexicon: the reading of "Manim": it has no say and no phonemes',
      'lexicon: the reading of "Vite": it has no say and no phonemes',
      'lexicon: the reading of "sin": its say is not a string',
      'lexicon: the reading of "cos": its phonemes for aula are not a string',
      'lexicon: the reading of "tan": it is not an object',
      'lexicon: the key "two words" is not one word',
      'lexicon: the key "(aula)" is not one word',
      'lexicon: the say of "GB" is empty',
      `lexicon: the aula phonemes of "Mobject" have symbols that the voices do not read: "/"`,
      'lexicon: the say of "Felix" is empty',
    ].map((message) => ["error", message, "lexicon.test.ts", line]),
  );
  // An entry with a problem is left out; the others apply.
  const { lexicon } = project.theme.narration;
  expect(phonemize(tested, "aula Mobject GB Felix", lexicon)).toBe(
    phonemize(tested, "[aula](/ˈaʊlə/) Mobject GB [Felix](/fˈilɪks/)", {}),
  );
  expect(
    checkLexicon(
      await resolvedVideo(
        AulaVideo({
          thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
          id: "words",
          music: false,
          title: say`Words`,
          chapters: [],
          theme: { narration: { lexicon: LEXICON } },
        }),
      ),
      {},
    ),
  ).toEqual([]);
});

test("the title and a heading are spoken with the lexicon, and the screen shows them as written (#491)", async () => {
  await using _run = await videoRun(await pageEngine());
  const timeline = one`In aula, a Mobject is a thing.`;
  const chapter = AulaChapter({
    id: "what-aula-s-mobject-draws",
    heading: say`What aula's Mobject draws`,
    metaphor: "a sheet",
    camera: "off",
    timeline,
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "aula-and-gb",
      music: false,
      title: say`Aula and GB`,
      theme: m.mergeTheme(theme, { narration: { lexicon: LEXICON } }),
      chapters: [lazy(chapter)],
    }),
  );
  const read = readChapter(project, 1, { host });
  expect(read.diagnostics).toEqual([]);
  const text = read.value;
  if (text == null) throw new Error("the chapter did not read");
  // The chapter card draws the heading of the chapter's text: it has no reading in it.
  expect(text.heading).toBe("What aula's Mobject draws");
  const script = narrationScript(tested, project, [text]);
  const [title, heading, first] = [script[0]?.[0], script[1]?.[0], script[1]?.[1]];
  if (title == null || heading == null || first == null) throw new Error("no cue");
  expect(title.text).toBe("Aula and GB.");
  expect(title.words.join(" ")).toBe(`[Aula](/ˈaʊlə/) and [GB](/${phonemize(tested, "Great Britain", {})}/).`);
  expect(heading.text).toBe("What aula's Mobject draws.");
  expect(heading.words).toEqual([
    "What",
    "[aula's](/ˈaʊləz/)",
    `[Mobject](/${phonemize(tested, "M object", {})}/)`,
    "draws.",
  ]);
  // The heading has the phonemes of the same words in a say.
  expect(phonemize(tested, heading.words.join(" "), {})).toBe(phonemize(tested, "What aula's Mobject draws.", LEXICON));
  expect(first.words).toContain("[aula](/ˈaʊlə/),");
  // The word times of the heading are on its written words, from the start of the chapter.
  const words = Uint32Array.from(heading.words, (_, i) => i * 500);
  const narration = chapterNarration(tested, [heading], [{ samples: 2000, words }], 1000);
  expect(narration.cues[0]?.text).toBe("What aula's Mobject draws.");
  expect(narration.cues[0]?.words.map((w) => [w.text, w.startFrame])).toEqual([
    ["What", 0],
    ["aula's", 500],
    ["Mobject", 1000],
    ["draws.", 1500],
  ]);
  // With no lexicon, the title is spoken as it is written. The heading has its readings in the
  // chapter text, as each say has (#499).
  const plain = narrationScript(tested, { titleParts: project.titleParts, theme: defaultTheme, language: "en" }, [
    text,
  ]);
  expect(plain[0]?.[0]?.words).toEqual(["Aula", "and", "GB."]);
  expect(plain[1]?.[0]?.words).toEqual(heading.words);
});

test("the provider tables of before #1132 are an error at AulaVideo", async () => {
  await using _run = await videoRun(await pageEngine());
  // A lexicon from JavaScript with no types, in the shape of #1071.
  const tables = { aula: { Felix: { say: "fee-lix" } } };
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "words",
      music: false,
      title: say`Words`,
      chapters: [],
      // @ts-expect-error A reading of #1071 is a table of providers.
      theme: { narration: { lexicon: tables } },
    }),
  );
  expect(checkLexicon(project, { host }).map((d) => d.message)).toEqual([
    'lexicon: the reading of "aula": "Felix" is not a key of a reading (say or phonemes)',
  ]);
});

/** `pronounce` of "Felix" with a reading from JavaScript with no types. */
const bad = (reading: unknown) => () => Reflect.apply(pronounce, undefined, ["Felix", reading]);

test("pronounce takes a say, phonemes for the providers that read phonemes, or both", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(bad({ phonemes: { phonon: "fˈilɪks" } })).toThrow(
    'pronounce: the reading of "Felix": "phonon" is not a provider of voices that reads phonemes (aula)',
  );
  expect(bad({ aula: { say: "fee-lix" } })).toThrow(
    'pronounce: the reading of "Felix": "aula" is not a key of a reading (say or phonemes)',
  );
  expect(bad({})).toThrow('pronounce: the reading of "Felix": it has no say and no phonemes');
  expect(bad({ phonemes: {} })).toThrow('pronounce: the reading of "Felix": it has no say and no phonemes');
});

test("each provider says its phonemes, else the say, else the word as written (#1132)", async () => {
  await using _run = await videoRun(await pageEngine());
  const lexicon: Lexicon = {
    Felix: { say: "fee-lix", phonemes: { aula: "fˈilɪks" } },
    GB: { say: "Great Britain" },
    Lottie: { phonemes: { aula: "lˈɒti" } },
  };
  const c = await cue(
    () => [
      paragraph({}, {}),
      say`Felix's GB, Lottie and ${pronounce("lead", { phonemes: { aula: "lˈɛd" } })} ${pronounce("read", { say: "red" })}.`,
      show`a hold``25%`,
    ],
    lexicon,
  );
  // aula: its phonemes, else the say, in the inline form.
  expect(c.words).toEqual([
    "[Felix's](/fˈilɪksɪz/)",
    `[GB](/${phonemize(tested, "Great Britain", {})}/),`,
    "[Lottie](/lˈɒti/)",
    "and",
    "[lead](/lˈɛd/)",
    `[read](/${phonemize(tested, "red", {})}/).`,
  ]);
  // The voice that reads text says the say; a word with no say is the written word.
  expect(c.plain).toEqual(["fee-lix's", "Great Britain,", "Lottie", "and", "lead", "red."]);
  expect(c.readers).toEqual([
    { phonemes: true, text: true },
    { phonemes: true, text: true },
    { phonemes: true, text: false },
    { phonemes: false, text: false },
    { phonemes: true, text: false },
    { phonemes: true, text: true },
  ]);
  // The say of a word with phonemes does not change the phonemes of the voices that read phonemes.
  expect(phonemize(tested, "Lottie and Felix", lexicon)).toBe(
    phonemize(tested, "[Lottie](/lˈɒti/) and [Felix](/fˈilɪks/)", {}),
  );
});

test("two lexicon calls for one video give the same lexicon: the passes borrow one", async () => {
  const bag = await pageEngine();
  await using _run = await videoRun(bag);
  const video = { language: "en" as const, theme: { narration: { lexicon: LEXICON } } };
  const first = getLexiconMemoized(bag, video);
  expect(getLexiconMemoized(bag, { ...video, theme: { narration: { lexicon: { ...LEXICON } } } })).toBe(first);
  expect(getLexiconMemoized(bag, { ...video, language: "es" })).not.toBe(first);
  expect(getLexiconMemoized(bag, { ...video, theme: { narration: { lexicon: {} } } })).not.toBe(first);
});
