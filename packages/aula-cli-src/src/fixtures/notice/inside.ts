import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "inside",
  heading: say`In the band`,
  metaphor: "a sheet",
  camera: "off",
  rows: () => [
    paragraph(),
    say`This note is too low: it sits in the band of the notice.`,
    show`a note fades in in the band``25%`((s) => {
      s.play(m.FadeIn(m.Text("too low", { fontSize: 20 }).moveTo([3, -3.7])));
    }),
  ],
});
