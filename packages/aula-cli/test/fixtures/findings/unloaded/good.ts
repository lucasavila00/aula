import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "good",
  heading: say`Good`,
  metaphor: "a square",
  ambientMotion: "off",
  timeline: () => [
    paragraph({}, {}),
    say`A square appears.`,
    show`a square fades in``25%`((s) => {
      // A finding that only a run of this chapter's moves gives.
      s.warn("fixture-good-ran", "the good chapter ran");
      s.play(m.FadeIn(m.Square({ sideLength: 1 })));
    }),
  ],
});
