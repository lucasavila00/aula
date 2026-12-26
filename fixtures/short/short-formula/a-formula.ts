import { m, AulaChapter, say, show, paragraph } from "@beff/aula";

export default AulaChapter({
  id: "a-formula",
  heading: say`A formula`,
  metaphor: "one line of algebra",
  ambientMotion: "off",
  timeline: () => [
    paragraph(),
    say`Equity is the gap.`,
    show`the formula writes itself``25%`((s) => {
      s.play(m.Write(m.MathTex("E", "=", "A", "-", "L", { fontSize: 72 })));
    }),
  ],
});
