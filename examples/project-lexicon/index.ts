import { defineProject, pronounce, say } from "@beff/aula";
import { lexicon, theme } from "example-kit";
import oneReading from "./one-reading.ts";

export default defineProject({
  id: "project-lexicon",
  music: false,
  title: say`The lexicon of aula, ${pronounce("read", { aula: { say: "red" }, phonon: { say: "red" } })} aloud`,
  theme,
  storyboard: `A small example of the project lexicon: the words that have one reading in all of the video. The kit gives the Manim names; the project adds its own words, with one reading for each provider of voices. The title and the heading use pronounce for a word whose reading changes with the context. One white Mobject label on the default background.`,
  lexicon: {
    aula: { ...lexicon.aula, aula: { phonemes: "ˈWlə" }, GB: { say: "Great Britain" } },
    phonon: { ...lexicon.phonon, aula: { say: "ow la" }, GB: { say: "Great Britain" } },
  },
  chapters: [oneReading],
});
