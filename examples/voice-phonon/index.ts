import { defineProject } from "@beff/aula";
import { theme } from "example-kit";
import twoVoices from "./two-voices.ts";

export default defineProject({
  id: "voice-phonon",
  music: false,
  title: "Another Voice",
  theme,
  // The voice of a run that gives none (`--voice`, or the player's setting). `aula/aula` is the
  // reference of the word times, and the voice of a page that cannot run Phonon.
  recommendedNarrator: "phonon/maeve",
  storyboard: `An example of a project that recommends a Phonon voice. One chapter: a bar that grows on each sentence.`,
  chapters: [twoVoices],
});
