import { m, defineChapter, say, show, paragraph } from "@beff/aula";

export default defineChapter({
  id: "a-dot",
  heading: "A dot",
  metaphor: "a dot",
  camera: "off",
  rows: () => [
    paragraph(),
    say`A dot.`,
    show`a gold dot fades in at the centre``25%`((s) => {
      s.play(m.FadeIn(m.Dot(m.ORIGIN, { radius: 0.3 }).setFill("#EBB24C")));
    }),
  ],
});
