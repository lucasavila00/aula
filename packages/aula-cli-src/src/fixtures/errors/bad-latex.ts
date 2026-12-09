import { m, defineChapter, paragraph, say, show } from "@beff/aula";

export default defineChapter({
  id: "bad-latex",
  heading: "Bad LaTeX",
  metaphor: "a formula",
  camera: "off",
  rows: () => [
    paragraph(),
    say`Words.`,
    show`a formula``25%`((s) => {
      s.add(m.MathTex("a^2", "+", "\\frac{b}"));
    }),
  ],
});
