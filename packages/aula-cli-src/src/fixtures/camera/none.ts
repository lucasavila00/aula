import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

// @ts-expect-error a chapter of plain JavaScript can leave out `camera`
export default AulaChapter({
  id: "no-camera",
  heading: say`No camera`,
  metaphor: "a square with no camera",
  timeline: () => [
    paragraph({}, {}),
    say`A square comes in.`,
    show`a square fades in``25%`((s) => {
      s.play(m.FadeIn(m.Square({ sideLength: 1 })));
    }),
  ],
});
