import { m, AulaChapter, say, show, paragraph } from "@beff/aula";

export default AulaChapter({
  id: "a-dot-appears",
  heading: say`A dot appears`,
  metaphor: "a dot",
  ambientMotion: "breathe",
  timeline: () => [
    paragraph(),
    say`A dot appears.`,
    show`a gold dot fades in at the centre``25%`((s) => {
      s.play(m.FadeIn(m.Dot(m.ORIGIN, { radius: 0.3 }).setFill("#EBB24C")));
    }),
  ],
});
