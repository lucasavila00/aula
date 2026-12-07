import { m, defineChapter, say, show, paragraph } from "@beff/aula";

export default defineChapter({
  heading: "A dot appears",
  metaphor: "a dot",
  camera: "push-in",
  rows: () => [
    paragraph(),
    say`A dot appears.`,
    show`a gold dot fades in at the centre``25%`((s) => {
      s.play(m.FadeIn(m.Dot(m.ORIGIN, { radius: 0.3 }).setFill("#EBB24C")));
    }),
  ],
});
