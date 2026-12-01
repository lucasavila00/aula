import { m, defineChapter, paragraph, say, show } from "@beff/aula";

export default defineChapter({
  heading: "Good",
  metaphor: "a square",
  rows: () => [
    paragraph(),
    say`A square appears.`,
    show`a square fades in`((s) => {
      // A finding that only a run of this chapter's moves gives.
      s.warn("the good chapter ran");
      s.play(m.FadeIn(m.Square({ sideLength: 1 })), { runTime: 0.8 });
    }),
  ],
});
