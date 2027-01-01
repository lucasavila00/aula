import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

// @ts-expect-error a chapter of plain JavaScript can leave out `ambientMotion`
export default AulaChapter({
  id: "no-ambient-motion",
  heading: say`No ambient motion`,
  metaphor: "a square with no ambient motion",
  timeline: () => [
    paragraph({}, {}),
    say`A square comes in.`,
    show`a square fades in``25%`((s) => {
      s.play(m.FadeIn(m.Square({ sideLength: 1 })));
    }),
  ],
});
