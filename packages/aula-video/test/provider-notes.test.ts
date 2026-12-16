// The provider notes of each run (#1071, #1385): a word that has a reading for one provider, but
// none for the other, gets a note naming the provider with no reading. A word with a reading for
// each provider, or with no reading at all, does not. A reading with phonemes and no say (#1132)
// has no reading for Phonon, which reads text; a reading with a say and no phonemes for aula
// has no reading for aula.
import path from "node:path";

import { AulaChapter, AulaThumbnail, AulaVideo, m, paragraph, pronounce, readChapter, say, show } from "@beff/aula";
import { v8Frames, narrationScript, phonemize, type ScriptCue } from "aula-engine";
import { expect, test } from "vitest";

import { noteLine, providerNotes } from "../src/notes.ts";
import { lazy, resolvedVideo } from "./test-inputs.ts";

const host = { frames: v8Frames, name: (file: string) => path.basename(file), exists: () => true };

const chapter = AulaChapter({
  id: "pipes",
  heading: say`Pipes`,
  metaphor: "a pipe",
  camera: "off",
  timeline: () => [
    paragraph({}, {}),
    say`The ${pronounce("lead", { phonemes: { aula: "lˈɛd" } })} pipe, Felix and ${pronounce("GB", { say: "Gee Bee" })}.`,
    say`Old ${pronounce("lead", { phonemes: { aula: "lˈɛd" } })} again, with Lottie and Felix's pipe.`,
    show`a hold``25%`,
  ],
});
const project = await resolvedVideo(
  AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id: "pipes",
    music: false,
    title: say`Pipes`,
    theme: {
      narration: {
        lexicon: {
          Felix: { say: "fee-lix", phonemes: { aula: "fˈilɪks" } },
          Lottie: { phonemes: { aula: "lˈɒti" } },
        },
      },
    },
    chapters: [lazy(chapter)],
  }),
);
const read = readChapter(project, 1, { host });
if (read.value == null) throw new Error("the chapter did not read");
const script = narrationScript(project, [read.value]);

test("each run: a note for each word with phonemes and no say, for phonon, with its uses", () => {
  const notes = providerNotes(script, null);
  expect(notes.map((note) => [note.word, note.kind, note.reading, note.uses])).toEqual([
    ["lead", "provider", "phonon", 2],
    ["Lottie", "provider", "phonon", 1],
  ]);
  const [note] = notes;
  if (note == null) throw new Error("no note");
  expect(noteLine(note)).toMatch(
    /^note: "lead": it has no reading for phonon, so the voices of phonon say it as written\. Give its reading a say: \{ say: "…", phonemes: … \} \(2 uses, the first at provider-notes\.test\.ts:\d+\)$/,
  );
});

test("one run: a word with phonemes and no say gives a note for phonon, and a word with a reading only for phonon gives a note for aula", () => {
  // One run, with the readers of each word: `lead` has phonemes for aula and no say, `read` has
  // a say (for Phonon) and no phonemes for aula, `Felix` has each, and `plain` has neither.
  const oneRun: ScriptCue[][] = [
    [
      {
        text: "Lead read Felix plain.",
        words: ["Lead", "read", "Felix", "plain."],
        plain: ["Lead", "read", "Felix", "plain."],
        readers: [
          { aula: true, phonon: false },
          { aula: false, phonon: true },
          { aula: true, phonon: true },
          { aula: false, phonon: false },
        ],
        sentences: Uint32Array.of(0),
        sentencePause: 1,
        kind: "paragraph",
        place: "providers.ts:3",
        pause: 0,
      },
    ],
  ];
  const notes = providerNotes(oneRun, null);
  expect(notes.map((note) => [note.word, note.kind, note.reading, note.uses])).toEqual([
    ["Lead", "provider", "phonon", 1],
    ["read", "provider", "aula", 1],
  ]);
  const [, aulaNote] = notes;
  if (aulaNote == null) throw new Error("no aula note");
  expect(noteLine(aulaNote)).toBe(
    'note: "read": it has no reading for aula, so the voices of aula say it as written. Give its reading a say: { say: "…", phonemes: … } (1 use, at providers.ts:3)',
  );
});

test("a voice of each provider speaks its own reading", () => {
  const cue = script[1]?.[1];
  if (cue == null) throw new Error("no cue");
  // aula speaks the phonemes, else the say (in misaki's inline form); phonon speaks the say.
  expect(cue.words.slice(0, 7)).toEqual([
    "The",
    "[lead](/lˈɛd/)",
    "pipe,",
    "[Felix](/fˈilɪks/)",
    "and",
    `[GB](/${phonemize("Gee Bee", {})}/).`,
    "Old",
  ]);
  expect(cue.plain.slice(0, 7)).toEqual(["The", "lead", "pipe,", "fee-lix", "and", "Gee Bee.", "Old"]);
});
