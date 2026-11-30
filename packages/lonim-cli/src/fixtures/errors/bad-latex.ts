import { m, defineChapter, paragraph, say, show } from "@beff/lonim";

export default defineChapter({
  heading: "Bad LaTeX",
  metaphor: "a formula",
  rows: () => [
    paragraph(),
    say("Words."),
    show("a formula", (s) => {
      s.add(m.MathTex("a^2", "+", "\\frac{b}"));
    }),
  ],
});
