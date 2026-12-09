// The notes of the provider of the voice of a run (#1071): a word that has a reading for another
// provider, but none for the provider of the voice, gets a note. A word with a reading for that
// provider, or with no reading at all, does not.
import path from "node:path";

import { defineChapter, defineProject, paragraph, pronounce, readChapter, say, show } from "@beff/aula-core";
import { v8Frames } from "@beff/aula-core/run";
import { narrationScript } from "@beff/aula-core/text";
import { expect, test } from "vitest";

import { noteLine, providerNotes } from "./notes.ts";

const host = { frames: v8Frames, name: (file: string) => path.basename(file), exists: () => true };

const chapter = defineChapter({
  id: "pipes",
  heading: "Pipes",
  metaphor: "a pipe",
  camera: "off",
  rows: () => [
    paragraph(),
    say`The ${pronounce("lead", { aula: { phonemes: "lˈɛd" } })} pipe, Felix and ${pronounce("GB", { phonon: { say: "Gee Bee" } })}.`,
    say`Old ${pronounce("lead", { aula: { phonemes: "lˈɛd" } })} again, with Lottie and Felix's pipe.`,
    show`a hold``25%`,
  ],
});
const project = defineProject({
  id: "pipes",
  music: false,
  title: "Pipes",
  lexicon: {
    aula: { Felix: { phonemes: "fˈilɪks" }, Lottie: { say: "lotty" } },
    phonon: { Felix: { say: "fee-lix" } },
  },
  chapters: [chapter],
});
const read = readChapter(project, 1, { host });
if (read.value === undefined) throw new Error("the chapter did not read");
const script = narrationScript(project, [read.value]);

test("a voice of phonon: a note for each word with only an aula reading, with its uses", () => {
  const notes = providerNotes(script, null, "phonon");
  expect(notes.map((note) => [note.word, note.uses])).toEqual([
    ["lead", 2],
    ["Lottie", 1],
  ]);
  const [note] = notes;
  if (note === undefined) throw new Error("no note");
  expect(noteLine(note)).toMatch(
    /^note: "lead": it has no phonon reading, so the voices of phonon say it as written\. Give phonon: \{ lead: \{ say: "…" \} \} \(2 uses, the first at provider-notes\.test\.ts:\d+\)$/,
  );
});

test("a voice of aula: a note for each word with only a phonon reading", () => {
  const notes = providerNotes(script, null, "aula");
  expect(notes.map((note) => [note.word, note.uses])).toEqual([["GB", 1]]);
  const [note] = notes;
  if (note === undefined) throw new Error("no note");
  expect(noteLine(note)).toMatch(/Give aula: \{ GB: \{ say: "…" \} \}/);
});

test("a voice of each provider speaks its own reading", () => {
  const cue = script[1]?.[1];
  if (cue === undefined) throw new Error("no cue");
  // aula speaks the words (phonemes in misaki's inline form), phonon speaks the plain text.
  expect(cue.words.slice(0, 7)).toEqual(["The", "[lead](/lˈɛd/)", "pipe,", "[Felix](/fˈilɪks/)", "and", "GB.", "Old"]);
  expect(cue.plain.slice(0, 7)).toEqual(["The", "lead", "pipe,", "fee-lix", "and", "Gee Bee.", "Old"]);
});
