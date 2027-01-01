import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "bad-latex",
  heading: say`Bad LaTeX`,
  metaphor: "a formula",
  ambientMotion: "off",
  timeline: () => [
    paragraph({}, {}),
    say`Words.`,
    show`a formula``25%`((s) => {
      s.add(m.MathTex("a^2", "+", "\\frac{b}"));
    }),
  ],
});
