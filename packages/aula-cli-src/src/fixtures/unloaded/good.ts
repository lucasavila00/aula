import { m, defineChapter, paragraph, say, show } from "@beff/aula";

export default defineChapter({
  id: "good",
  heading: "Good",
  metaphor: "a square",
  camera: "off",
  rows: () => [
    paragraph(),
    say`A square appears.`,
    show`a square fades in``25%`((s) => {
      // A finding that only a run of this chapter's moves gives.
      s.warn("fixture-good-ran", "the good chapter ran");
      s.play(m.FadeIn(m.Square({ sideLength: 1 })));
    }),
  ],
});
