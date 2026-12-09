// The notes of a run with a voice that reads text (#934): a word with a reading in phonemes gets a
// note, a word with a reading in words does not.
import path from "node:path";

import { defineChapter, defineProject, paragraph, pronounce, readChapter, say, show } from "@beff/aula-core";
import { v8Frames } from "@beff/aula-core/run";
import { narrationScript } from "@beff/aula-core/text";
import { expect, test } from "vitest";

import { noteLine, textVoiceNotes } from "./notes.ts";

const host = { frames: v8Frames, name: (file: string) => path.basename(file), exists: () => true };

test("a word with a reading in phonemes gets one note for a text voice, with its uses", () => {
  const chapter = defineChapter({
    id: "pipes",
    heading: "Pipes",
    metaphor: "a pipe",
    camera: "off",
    rows: () => [
      paragraph(),
      say`The ${pronounce("lead", { phonemes: "lˈɛd" })} pipe and the ${pronounce("GB", { say: "Gee Bee" })} drive.`,
      say`Old ${pronounce("lead", { phonemes: "lˈɛd" })} again.`,
      show`a hold``25%`,
    ],
  });
  const project = defineProject({ id: "pipes", music: false, title: "Pipes", chapters: [chapter] });
  const read = readChapter(project, 1, { host });
  if (read.value === undefined) throw new Error("the chapter did not read");
  const notes = textVoiceNotes(narrationScript(project, [read.value]), null, "phonon/maeve");
  expect(notes.map((note) => [note.word, note.uses])).toEqual([["lead", 2]]);
  const [note] = notes;
  if (note === undefined) throw new Error("no note");
  expect(noteLine(note)).toMatch(
    /^note: "lead": the voice phonon\/maeve reads text: it says the word as written\. Give \{ say: "…" \} \(2 uses, the first at text-voice-notes\.test\.ts:\d+\)$/,
  );
});
