import { AulaVideo, m, pronounce, say } from "@beff/aula";
import { method } from "@beff/aula-method";
import { theme } from "example-kit";
import oneReading from "./one-reading.ts";

export default AulaVideo({
  base: method(),
  id: "video-lexicon",
  music: false,
  title: say`The lexicon of aula, ${pronounce("read", { say: "red" })} aloud`,
  theme: m.mergeTheme(theme, {
    narration: { lexicon: { aula: { say: "ow la", phonemes: { aula: "ˈWlə" } }, GB: { say: "Great Britain" } } },
  }),
  storyboard: `A small example of the project lexicon: the words that have one reading in all of the video. The kit gives the Manim names; the project adds its own words, with a say for every provider of voices and phonemes for aula. The title and the heading use pronounce for a word whose reading changes with the context. One white Mobject label on the default background.`,
  chapters: [oneReading],
});
