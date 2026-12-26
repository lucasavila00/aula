import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "words-of-lottie",
  // The project lexicon decides the word of the heading.
  heading: say`Words of Lottie`,
  metaphor: "a square",
  ambientMotion: "off",
  timeline: () => [
    paragraph({}, {}),
    // An unknown word (two uses), an ambiguous word, a sign that no rule reads, and a word of the video lexicon.
    say`Vrelkin draws the sin of x, and Lottie keeps it.`,
    show`a square fades in``25%`((s) => {
      s.play(m.FadeIn(m.Square({ sideLength: 1 })));
    }),
    paragraph({}, {}),
    say`Then Vrelkin's file is 4 GB, and the code in GB is short. The engine is vello. Ca2+ goes in.`,
    show`the square stays``25%`((s) => {
      s.wait(1);
    }),
  ],
});
