import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "camera-breathe",
  heading: say`Camera breathe`,
  metaphor: "a square for breathe",
  camera: "breathe",
  rows: () => [
    paragraph(),
    say`A square comes in.`,
    show`a square fades in``25%`((s) => {
      s.play(m.FadeIn(m.Square({ sideLength: 1 })));
    }),
  ],
});
