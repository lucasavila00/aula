import { m, defineChapter, paragraph, say, show } from "@beff/aula";

export default defineChapter({
  heading: "Words",
  metaphor: "a square",
  rows: () => [
    paragraph(),
    // An unknown word (two uses), an ambiguous word, and a word of the project lexicon.
    say`Manim draws the sin of x, and Lottie keeps it.`,
    show`a square fades in``25%`((s) => {
      s.play(m.FadeIn(m.Square({ sideLength: 1 })));
    }),
    paragraph(),
    say`Then Manim's file is 4 GB, and the code in GB is short. Vello draws it.`,
    show`the square stays``25%`((s) => {
      s.wait(1);
    }),
  ],
});
