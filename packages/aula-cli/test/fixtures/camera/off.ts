import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "camera-off",
  heading: say`Camera off`,
  metaphor: "a square for off",
  camera: "off",
  timeline: () => [
    paragraph({}, {}),
    say`A square comes in.`,
    show`a square fades in``25%`((s) => {
      s.play(m.FadeIn(m.Square({ sideLength: 1 })));
    }),
  ],
});
