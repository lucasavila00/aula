import { defineProject } from "@beff/aula";
import { lexicon, theme } from "example-kit";
import oneReading from "./one-reading.ts";

export default defineProject({
  title: "The lexicon of aula",
  theme,
  storyboard: `A small example of the project lexicon: the words that have one reading in all of the video. The kit gives the Manim names; the project adds its own words. One white Mobject label on the default background.`,
  lexicon: {
    ...lexicon,
    aula: { phonemes: "ˈWlə" },
    GB: { say: "Great Britain" },
  },
  chapters: [oneReading],
});
