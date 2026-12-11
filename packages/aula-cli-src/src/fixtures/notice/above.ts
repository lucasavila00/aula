import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "above",
  heading: say`Above the band`,
  metaphor: "a sheet",
  camera: "push-in",
  rows: () => [
    paragraph(),
    say`The two notes sit at the bottom edge, above the notice.`,
    show`two notes fade in at the bottom edge``25%`((s) => {
      // The bottom edge is the top of the notice band.
      const left = m.Text("example values", { fontSize: 20 }).toCorner(m.DL, { buff: 0.3 });
      const right = m.Text("schematic", { fontSize: 20 }).toEdge(m.DOWN, { buff: 0.3 });
      s.play(m.FadeIn(left), m.FadeIn(right));
    }),
  ],
});
