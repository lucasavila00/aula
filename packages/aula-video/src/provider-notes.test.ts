// The notes of the provider of the voice of a run (#1071): a word that has a reading for another
// provider, but none for the provider of the voice, gets a note. A word with a reading for that
// provider, or with no reading at all, does not. A say is for every provider (#1132), so only a
// reading with phonemes and no say has a note: for the voices of Phonon, which read text.
import path from "node:path";

import { AulaChapter, AulaVideo, paragraph, pronounce, readChapter, say, show } from "@beff/aula-core";
import { v8Frames } from "@beff/aula-core/run";
import { narrationScript, phonemize } from "@beff/aula-core/text";
import { expect, test } from "vitest";

import { noteLine, providerNotes } from "./notes.ts";

const host = { frames: v8Frames, name: (file: string) => path.basename(file), exists: () => true };

const chapter = AulaChapter({
  id: "pipes",
  heading: say`Pipes`,
  metaphor: "a pipe",
  camera: "off",
  rows: () => [
    paragraph(),
    say`The ${pronounce("lead", { phonemes: { aula: "lˈɛd" } })} pipe, Felix and ${pronounce("GB", { say: "Gee Bee" })}.`,
    say`Old ${pronounce("lead", { phonemes: { aula: "lˈɛd" } })} again, with Lottie and Felix's pipe.`,
    show`a hold``25%`,
  ],
});
const project = AulaVideo({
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
  chapters: [chapter],
});
const read = readChapter(project, 1, { host });
if (read.value === undefined) throw new Error("the chapter did not read");
const script = narrationScript(project, [read.value]);

test("a voice of phonon: a note for each word with phonemes and no say, with its uses", () => {
  const notes = providerNotes(script, null, "phonon");
  expect(notes.map((note) => [note.word, note.uses])).toEqual([
    ["lead", 2],
    ["Lottie", 1],
  ]);
  const [note] = notes;
  if (note === undefined) throw new Error("no note");
  expect(noteLine(note)).toMatch(
    /^note: "lead": it has no reading for phonon, so the voices of phonon say it as written\. Give its reading a say: \{ say: "…", phonemes: … \} \(2 uses, the first at provider-notes\.test\.ts:\d+\)$/,
  );
});

test("a voice of aula: no note, as each reading has a say or phonemes for aula", () => {
  expect(providerNotes(script, null, "aula")).toEqual([]);
});

test("a voice of each provider speaks its own reading", () => {
  const cue = script[1]?.[1];
  if (cue === undefined) throw new Error("no cue");
  // aula speaks the phonemes, else the say (in misaki's inline form); phonon speaks the say.
  expect(cue.words.slice(0, 7)).toEqual([
    "The",
    "[lead](/lˈɛd/)",
    "pipe,",
    "[Felix](/fˈilɪks/)",
    "and",
    `[GB](/${phonemize("Gee Bee")}/).`,
    "Old",
  ]);
  expect(cue.plain.slice(0, 7)).toEqual(["The", "lead", "pipe,", "fee-lix", "and", "Gee Bee.", "Old"]);
});
