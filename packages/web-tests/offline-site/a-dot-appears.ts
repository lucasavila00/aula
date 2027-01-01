import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "a-dot-appears",
  heading: say`A dot appears`,
  metaphor: "a dot",
  ambientMotion: "off",
  timeline: () => [
    paragraph({}, {}),
    say`A dot of 1 GB appears.`,
    show`a gold dot fades in at the centre``25%`((s) => {
      s.play(m.FadeIn(m.Dot(m.ORIGIN, { radius: 0.3 }).setFill("#EBB24C")));
    }),
  ],
});
