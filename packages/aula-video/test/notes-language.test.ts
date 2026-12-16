// The notes of `aula check` in a language with no data for some note kinds (#1462): English
// is not special. A pt-BR (or es) cue goes through the word notes and the provider notes
// as an English cue does; where no ambiguous list and no dictionary to miss exist, one
// missing-data note names what is missing instead of a silent empty list.
import path from "node:path";

import {
  AulaChapter,
  AulaThumbnail,
  AulaVideo,
  loadChapters,
  m,
  paragraph,
  readChapter,
  resolveVideo,
  say,
  show,
} from "@beff/aula";
import { v8Frames, narrationScript, setNarrationLanguage, type ScriptCue } from "aula-engine";
import type { ThemePart } from "@beff/aula";
import { EN, lazy } from "./test-inputs.ts";
import { oneNarrator } from "aula-voice";
import { expect, test } from "vitest";

import { noteLine, providerNotes, wordNotes } from "../src/notes.ts";
import { videoTimeline } from "../src/video-timeline.ts";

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

const host = { frames: v8Frames, name: (file: string) => path.basename(file), exists: () => true };

/** One script cue with a reading of each provider for each word. */
const cue = (text: string, words: string[], place: string | null | undefined): ScriptCue => ({
  text,
  words,
  plain: words,
  readers: words.map(() => ({ aula: true, phonon: true })),
  sentences: Uint32Array.of(0),
  sentencePause: 1,
  kind: "paragraph",
  ...(place == null ? {} : { place }),
  pause: 0,
});

const script: ScriptCue[][] = [
  [cue("Título.", ["Título."], null)],
  [cue("A casa.", ["A", "casa."], "casa.ts:3"), cue("O carinho.", ["O", "carinho."], "casa.ts:5")],
];

test("a language with no ambiguous list gets one missing-data note, in the shape of the other notes", () => {
  const unclear = [[[]], [[], []]];
  expect(wordNotes(script, null, unclear, "pt-BR")).toEqual([
    {
      word: "pt-BR",
      kind: "missing-data",
      reading: "no ambiguous list and no dictionary to miss",
      uses: 3,
      place: null,
    },
  ]);
  expect(noteLine(wordNotes(script, null, unclear, "pt-BR")[0]!)).toBe(
    'note: "pt-BR": aula has no ambiguous list and no dictionary to miss for pt-BR, so a word whose reading the context decides gets no note here (3 uses, the first at the title)',
  );
  expect(wordNotes(script, null, unclear, "es")[0]).toMatchObject({ word: "es", kind: "missing-data" });
  // Chapters in the scope only: the title card is chapter 0.
  expect(wordNotes(script, [1], unclear, "pt-BR")).toEqual([
    {
      word: "pt-BR",
      kind: "missing-data",
      reading: "no ambiguous list and no dictionary to miss",
      uses: 2,
      place: "casa.ts:3",
    },
  ]);
});

test("English gets no missing-data note", () => {
  expect(wordNotes(script, null, [[[]], [[], []]], "en")).toEqual([]);
  expect(wordNotes(script, null, [[[{ word: "vello", kind: "unknown", reading: "vˈɛlQ" }]], [[], []]], "en")).toEqual([
    { word: "vello", kind: "unknown", reading: "vˈɛlQ", uses: 1, place: null },
  ]);
});

const chapter = AulaChapter({
  id: "casa",
  heading: say`A casa`,
  metaphor: "a casa",
  camera: "off",
  timeline: () => [
    paragraph({}, {}),
    say`O Docker chega em casa.`,
    show`a casa``25%`((s) => {
      s.play(m.FadeIn(m.Square({ sideLength: 1 })));
    }),
  ],
});

/** A pt-BR project whose lexicon gives Docker phonemes for aula and no say: Phonon pt-BR
 * voices exist (12 in the catalogue), so the provider note applies as in English. */
const ptProject = () =>
  loadChapters(
    resolveVideo(
      AulaVideo({
        thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
        id: "casa-pt",
        music: false,
        title: say`Título`,
        theme: m.mergeTheme(theme, { narration: { lexicon: { Docker: { phonemes: { aula: "dˈɔker" } } } } }),
        chapters: [lazy(chapter)],
      }),
      { ...EN, language: "pt-BR" },
    ),
  );

test("the provider notes run for pt-BR: a phonemes-only reading has no reading for phonon", async () => {
  const project = await ptProject();
  const read = readChapter(project, 1, { host });
  if (read.value == null) throw new Error("the chapter did not read");
  const ptScript = narrationScript(project, [read.value]);
  try {
    expect(providerNotes(ptScript, null).map((n) => [n.word, n.kind, n.reading, n.uses])).toEqual([
      ["Docker", "provider", "phonon", 1],
    ]);
    // The word notes of the same script are the missing-data note alone: no word of it is
    // read by the English ambiguous list, and no dictionary in the pipe is missed.
    expect(wordNotes(ptScript, null, null, "pt-BR").map((n) => n.kind)).toEqual(["missing-data"]);
  } finally {
    setNarrationLanguage("en");
  }
});

test("a pt-BR video timeline carries the missing-data note and the provider note", async () => {
  const narrators = oneNarrator({
    speak: () => Promise.reject(new Error("check does not speak")),
    time: () => Promise.reject(new Error("check does not time the sound")),
    tryTime: () => Promise.reject(new Error("check does not time the sound")),
    predict: async (words) => ({
      _tag: "Right" as const,
      right: { samples: words.join(" ").length * 6, sampleRate: 100, sentences: null, words: null },
    }),
  });
  const built = await videoTimeline(narrators, await ptProject(), host, [], () => Promise.resolve(), []);
  try {
    const all = [...built.notes, ...built.chapters.flatMap((c) => [...c.notes, ...c.items.flatMap((i) => i.unclear)])];
    expect(all.map((n) => [n.word, n.kind, n.reading])).toEqual(
      expect.arrayContaining([
        ["pt-BR", "missing-data", "no ambiguous list and no dictionary to miss"],
        ["Docker", "provider", "phonon"],
      ]),
    );
    expect(built.errors).toBe(0);
  } finally {
    setNarrationLanguage("en");
  }
});
