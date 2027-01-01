import { m, AulaChapter, say, show, paragraph } from "@beff/aula";

export default AulaChapter({
  id: "a-dot",
  heading: say`A dot`,
  metaphor: "a dot",
  ambientMotion: "off",
  timeline: () => [
    paragraph(),
    say`A dot.`,
    show`a gold dot fades in at the centre``25%`((s) => {
      s.play(m.FadeIn(m.Dot(m.ORIGIN, { radius: 0.3 }).setFill("#EBB24C")));
    }),
  ],
});
