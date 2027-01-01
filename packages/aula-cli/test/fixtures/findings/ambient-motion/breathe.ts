import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "ambient-motion-breathe",
  heading: say`Ambient motion breathe`,
  metaphor: "a square for breathe",
  ambientMotion: "breathe",
  timeline: () => [
    paragraph({}, {}),
    say`A square comes in.`,
    show`a square fades in``25%`((s) => {
      s.play(m.FadeIn(m.Square({ sideLength: 1 })));
    }),
  ],
});
