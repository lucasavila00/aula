// A small example of the project lexicon: the words that have one reading in all of the video. The kit gives the Manim names; the project adds its own words. The heading uses pronounce for a word whose reading changes with the context, and the theme gives the reading of that word in the title. One white Mobject label on the default background.
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail(() => m.Text("Lexicon", { fontSize: 96 }));
